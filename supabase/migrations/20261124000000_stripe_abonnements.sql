-- Colonnes de facturation Stripe, et extension du verrou de lecture seule.
--
-- CE QUI FAIT AUTORITÉ POUR LES DROITS : `profiles.plan`, et lui seul.
-- Tout le produit lit déjà `plan` pour décider ce qui est permis (lib/plans.tsx,
-- lib/mailbox-quota.ts, lib/ai-usage.ts). Les quatre colonnes ajoutées ici sont
-- de la COMPTABILITÉ : elles disent d'où vient le forfait et jusqu'à quand il
-- est payé, elles ne gardent aucune porte. Un seul endroit à lire pour savoir
-- ce qu'un compte a le droit de faire, c'est ce qui évite qu'un oubli dans une
-- route ouvre le Pro à tout le monde.
--
-- Pourquoi chacune existe :
--
--   stripe_customer_id      Sans elle, chaque passage en caisse créerait un
--                           NOUVEAU client Stripe pour la même personne : les
--                           moyens de paiement enregistrés et l'historique de
--                           factures seraient éparpillés sur plusieurs fiches,
--                           et le portail de gestion n'en montrerait qu'une.
--   stripe_subscription_id  Pour retrouver l'abonnement sans interroger Stripe.
--   subscription_status     L'état brut rendu par Stripe (active, past_due,
--                           canceled…). Conservé tel quel plutôt que traduit :
--                           `past_due` n'est pas `canceled`, et confondre les
--                           deux couperait l'accès à quelqu'un dont la carte
--                           est simplement à renouveler.
--   current_period_end      La fin de la période PAYÉE. Une annulation chez
--                           Stripe est un `cancel_at_period_end` : le client a
--                           payé son mois, il le garde jusqu'au bout. Sans
--                           cette date, on le rétrograderait le jour du clic,
--                           c'est-à-dire qu'on lui prendrait ce qu'il a payé.

alter table public.profiles
  add column if not exists stripe_customer_id text,
  add column if not exists stripe_subscription_id text,
  add column if not exists subscription_status text,
  add column if not exists current_period_end timestamptz;

-- Un client Stripe ne peut appartenir qu'à un seul compte. L'index sert aussi
-- au webhook, qui n'a que le `customer` pour retrouver la ligne : sans index,
-- chaque événement Stripe provoquerait un parcours complet de la table.
-- Partiel sur `not null` — des milliers de comptes gratuits n'ont pas de
-- client Stripe, et NULL n'entre pas en conflit avec NULL de toute façon.
create unique index if not exists profiles_stripe_customer_id_unique
  on public.profiles (stripe_customer_id)
  where stripe_customer_id is not null;


---------------------------------------------------------------------------
-- Le verrou de lecture seule couvre désormais les quatre nouvelles colonnes.
--
-- ⚠️ La fonction ci-dessous est le corps EXACT de la migration
-- 20261105000000, avec UNE SEULE insertion : la section « 1 bis ». Elle n'a
-- pas été réécrite de mémoire, et c'est délibéré — une première tentative de
-- reconstruction avait régressé trois points d'un coup :
--
--   · `current_date` au lieu de `(now() at time zone 'UTC')::date`, soit
--     exactement le bug de fuseau que 20261105000000 avait corrigé ;
--   · les `coalesce` disparus autour de `ai_replies_count` ;
--   · et surtout une comparaison de mois qui, sur une date NULL, rendait NULL
--     au lieu de vrai — la baisse du compteur serait alors passée.
--
-- Recopier une fonction de sécurité de mémoire est un mauvais réflexe : les
-- régressions y sont silencieuses, aucun test ne les attrape, et le verrou a
-- l'air d'être là.
---------------------------------------------------------------------------
create or replace function public.profiles_facturation_lecture_seule()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  ancien_mois timestamp;
  nouveau_mois timestamp;
begin
  -- Tout ce qui n'est pas le navigateur d'un utilisateur connecté passe :
  -- routes serveur (service_role), administration (postgres), éditeur SQL.
  if current_user <> 'authenticated' then
    return new;
  end if;

  ---------------------------------------------------------------------------
  -- 1 · Le forfait ne bouge jamais depuis le client.
  ---------------------------------------------------------------------------
  if new.plan is distinct from old.plan then
    raise exception
      'profiles.plan est en lecture seule depuis le client (tentative : % -> %)',
      old.plan, new.plan
      using errcode = 'insufficient_privilege';
  end if;

  ---------------------------------------------------------------------------
  -- 1 bis · Les colonnes Stripe non plus.
  --
  -- Elles ne sont ecrites que par le webhook et par la route de passage en
  -- caisse, tous deux en service_role, donc exemptes plus haut. Sans ce
  -- verrou, un navigateur pourrait poser current_period_end en 2099, ou se
  -- rattacher au stripe_customer_id de quelqu un d autre — ce qui ouvrirait
  -- le portail de facturation d un tiers, donc ses factures et son moyen de
  -- paiement. C est le plus grave des deux.
  ---------------------------------------------------------------------------
  if new.stripe_customer_id is distinct from old.stripe_customer_id
     or new.stripe_subscription_id is distinct from old.stripe_subscription_id
     or new.subscription_status is distinct from old.subscription_status
     or new.current_period_end is distinct from old.current_period_end then
    raise exception
      'les colonnes de facturation Stripe sont en lecture seule depuis le client'
      using errcode = 'insufficient_privilege';
  end if;

  ---------------------------------------------------------------------------
  -- 2 · La date de remise à zéro ne recule pas, et ne part pas dans le futur.
  --
  -- lib/ai-usage.ts teste une DIFFÉRENCE de mois, pas un ordre : une date
  -- placée dans un mois passé et une date placée dans un mois futur vident
  -- toutes les deux le quota. Les deux sens doivent être fermés.
  --
  -- Comparaisons de DATE à DATE, sans cast : voir l'en-tête.
  ---------------------------------------------------------------------------
  if old.ai_replies_reset_at is not null then
    if new.ai_replies_reset_at is null then
      raise exception
        'profiles.ai_replies_reset_at ne peut pas être vidée depuis le client'
        using errcode = 'insufficient_privilege';
    end if;

    if new.ai_replies_reset_at < old.ai_replies_reset_at then
      raise exception
        'profiles.ai_replies_reset_at ne peut pas reculer (% -> %)',
        old.ai_replies_reset_at, new.ai_replies_reset_at
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  -- Un jour de marge : le serveur pose la date en UTC, et un client dans un
  -- fuseau en avance ne doit pas se faire refuser une écriture légitime.
  if new.ai_replies_reset_at is not null
     and new.ai_replies_reset_at > ((now() at time zone 'UTC')::date + 1) then
    raise exception
      'profiles.ai_replies_reset_at ne peut pas être placée dans le futur (%)',
      new.ai_replies_reset_at
      using errcode = 'insufficient_privilege';
  end if;

  ---------------------------------------------------------------------------
  -- 3 · Le compteur ne baisse QUE lors d'un changement de mois.
  --
  -- C'est ce qui permet de tenir sans connaître le corps de
  -- `increment_ai_usage` : qu'elle soit SECURITY DEFINER (exemptée par
  -- `current_user`) ou SECURITY INVOKER, elle ne fait jamais que deux choses
  -- — incrémenter, ou repartir de zéro en changeant de mois.
  ---------------------------------------------------------------------------
  if coalesce(new.ai_replies_count, 0) < coalesce(old.ai_replies_count, 0) then
    ancien_mois  := date_trunc('month', old.ai_replies_reset_at);
    nouveau_mois := date_trunc('month', new.ai_replies_reset_at);

    if ancien_mois is null or nouveau_mois is null or ancien_mois = nouveau_mois then
      raise exception
        'profiles.ai_replies_count ne peut baisser que lors du changement de mois (% -> %)',
        old.ai_replies_count, new.ai_replies_count
        using errcode = 'insufficient_privilege';
    end if;
  end if;

  return new;
end
$$;
