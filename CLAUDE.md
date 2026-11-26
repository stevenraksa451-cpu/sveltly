# Sveltly

Application de tri d'emails par IA pour indépendants. Next.js 15 (App Router),
React 19, Supabase, Groq. Interface en français, vouvoiement.

---

## Décisions à ne pas défaire

Ces points ont été tranchés après analyse. Les revisiter demande une raison —
pas un réflexe.

### Dépendances : ne rien ajouter sans demander

Le projet n'a **ni shadcn/ui, ni Radix, ni framer-motion, ni lucide-react**, et
c'est délibéré. Tout est en **CSS Modules + SVG inline**. Les animations
(cascade, easing type ressort, compteurs, parallaxe, pause hors écran) sont
faites en CSS + `IntersectionObserver`. Ajouter framer-motion coûterait ~40 kB
gz sur des pages vitrine pour un résultat équivalent.

### Honnêteté du contenu — règle absolue

Le site ne décrit que ce que l'application fait **réellement**, vérifié dans le
code. Interdits, sans exception :

- **« Chiffrement de bout en bout »** — impossible ici : les emails doivent être
  lisibles côté serveur pour être analysés. La formule figurait sur la landing,
  elle a été retirée. Les pages Sécurité la démentent explicitement.
- **SOC 2, ISO 27001** ou toute certification — Sveltly n'en a aucune.
- **« Aucun mot de passe stocké »** — faux : l'app propose aussi une inscription
  email + mot de passe via Supabase Auth. Formulation correcte : Sveltly ne voit
  jamais le mot de passe **Gmail** (OAuth).
- Faux témoignages, faux logos clients, chiffres inventés.

Ce qui manque est signalé là où ça devrait se trouver (paiement Stripe, export
de données, Outlook).

#### Boîtes mail : `lib/providers.ts` est la source unique

Le site s'est contredit pendant plusieurs versions. Le hero annonçait
« Gmail & Outlook », les CGU et la politique de confidentialité parlaient d'un
« compte Gmail ou Outlook connecté », pendant que `/faq` et `/produit`
disaient qu'Outlook n'était pas supporté — les deux affirmations visibles sur
le même site, à deux clics d'écart.

`lib/providers.ts` tranche désormais pour tout le monde. Chaque fournisseur y
porte un `status` qui décrit le CODE, pas l'intention :

| `status` | sens | affichage |
|---|---|---|
| `live` | une route OAuth existe et fonctionne | nom en encre pleine |
| `planned` | décidé et spécifié, pas branché | nom pâli + pastille « Bientôt » |

Les pages lisent `PROVIDERS` (logos du hero), `PROVIDERS_LIVE_LABEL` (toute
phrase qui décrit le fonctionnement réel : étapes, CGU, confidentialité) ou
`PROVIDERS_ANSWER` (« quelles boîtes puis-je connecter ? »). Le jour où
Outlook est branché, un seul `status` à basculer et les sept endroits suivent
ensemble. **Ne jamais réécrire « Gmail » ou « Outlook » en dur** dans une page
publique : c'est précisément comme ça que la contradiction est née.

Et jamais de date. « Bientôt » sans échéance est une intention ; « en mars »
est une promesse, et on n'en fait pas.

### Forfaits : trois règles tirées d’un audit

**1. Le plafond de boîtes mail a UNE source : `lib/mailbox-quota.ts`.**
Trois routes créent une ligne dans `mailboxes` — `/api/mailboxes/callback`,
`app/auth/callback` et `/api/save-token` (les deux moitiés de la connexion
Google, selon que Supabase renvoie un code ou un fragment). La règle ne
vivait que dans la première : un compte Gratuit ayant déjà ajouté une boîte
repartait d’une reconnexion Google avec deux boîtes. Toute nouvelle route qui
écrit dans `mailboxes` passe par `boiteAutorisee`.

Les trois ne réagissent pas pareil à un refus, et c’est voulu : dans les
réglages l’utilisateur a demandé une boîte, un refus doit se voir ; sur un
chemin de connexion il a demandé à se connecter, et la connexion aboutit.

**0. Le quota de 50 est RÉPARTI sur le mois, pas consommé d'un bloc.**
`plafondQuotidien` (`lib/ai-usage.ts`) rend le plafond CUMULÉ autorisé à la
date du jour : `ceil(50 × jour / joursDansLeMois)`. Le 1er → 2, le 5 → 9, le
15 → 25, le dernier jour → 50.

Pourquoi : consommées d'un bloc, les 50 réponses s'épuisaient vers le
**5e jour** sur une boîte active, et l'IA se taisait les 25 suivants — soit
trois quarts du mois de produit muet **avant** la décision d'achat. Le total
en tokens est RIGOUREUSEMENT identique ; seule la distribution change.

⚠️ **Aucune colonne ajoutée.** Le plafond se déduit de la date et du compteur
mensuel existant. Un compteur quotidien aurait demandé une colonne de plus et
une seconde remise à zéro à faire tomber juste, avec son fuseau et ses
pièges.

⚠️ **L'allocation non consommée s'accumule**, et c'est voulu : qui n'ouvre
pas Sveltly pendant trois semaines retrouve le 21 un plafond de 35,
utilisable d'un coup. Ce n'est pas « 2 par jour », c'est « 50 sur le mois,
sans pouvoir tout brûler le premier jour ».

Les deux épuisements sont **distingués côté client** (`dailyCapReached` vs
`limitReached`) : le mois épuisé appelle un passage à Pro, le plafond du jour
se relève demain. Les confondre reviendrait à vendre un abonnement à
quelqu'un qui n'a qu'à revenir.

**2. Le mode dégradé arrête BIEN PLUS que les brouillons.**
Passé le quota mensuel, `/api/analyze` rend `buildFallback` : classement par
mots-clés, `hasActionItem` forcé à false (aucune tâche), aucun `dailySummary`
(le Résumé du jour retombe sur les objets d’emails), et un rendez-vous détecté
**sans date** — donc jamais planifié. Quatre promesses du forfait Gratuit
tombent ensemble.

Le site affirmait le contraire à trois endroits, dont la FAQ de `/tarifs` qui
répondait précisément à cette question. **Toute phrase décrivant ce que le
forfait Gratuit continue de faire doit être relue contre `buildFallback`**,
pas contre l’intention du forfait. C’est la règle d’honnêteté du contenu,
appliquée aux limites.

**3. `profiles.plan` est protégé par un déclencheur, pas par RLS.**
RLS porte sur la LIGNE. Le navigateur écrit légitimement dans `profiles`
(réglages, onboarding), donc UPDATE lui est accordé — et couvrait toutes les
colonnes, `plan` comprise. Voir la migration
`20261022000000_profiles_facturation_lecture_seule.sql`, qui explique
pourquoi un déclencheur et pas `revoke update (plan)`.

Le compteur mensuel est protégé par la même fonction, avec une règle qui
tient **sans connaître le corps de `increment_ai_usage`** — écrite
directement dans Supabase, absente de ce dépôt, et qu’on ne pouvait donc ni
basculer en SECURITY DEFINER ni bloquer à l’aveugle sans risquer de figer le
compteur :

- `ai_replies_count` ne peut **baisser que si le mois de**
  `ai_replies_reset_at` **change dans la même écriture**. C’est exactement
  ce que fait la remise à zéro mensuelle, et rien d’autre.
- `ai_replies_reset_at` ne peut ni reculer, ni partir dans le futur.
  ⚠️ Les deux sens comptent : `lib/ai-usage.ts` teste une DIFFÉRENCE de mois,
  pas un ordre — un mois passé et un mois futur vident tous les deux le quota.

⚠️ **`ai_replies_reset_at` est une colonne `date`, pas un timestamp — ne
jamais la caster.** La première version du déclencheur écrivait
`date_trunc('month', (ai_replies_reset_at::timestamptz) at time zone 'UTC')`,
en croyant « tronquer en UTC pour coller à `getUTCMonth()` ». Le raisonnement
reposait sur une hypothèse jamais vérifiée.

Une date n'a pas de fuseau. La caster force PostgreSQL à inventer une heure,
et il prend celle de la SESSION — ce qui déplace la date, donc parfois le
mois. Mesuré sur la base réelle :

```
date 2026-11-01, session UTC           -> 2026-11-01   (novembre)
date 2026-11-01, session Europe/Paris  -> 2026-10-01   (OCTOBRE)
date 2026-11-01, sans cast             -> 2026-11-01   (novembre)
```

Supabase tourne en UTC, donc rien ne divergeait — c'était une bombe à
retardement, pas une panne. Corrigé par la migration `20261105000000` : on
compare les dates entre elles, sans cast. `increment_ai_usage` procédait déjà
ainsi ; les deux lisent enfin le mois de la même façon, ce que l'ajout d'un
cast croyait justement garantir.

Vérifié après correction dans **trois fuseaux de session** (UTC,
Europe/Paris, America/Montreal) : les trois tentatives bloquées, l'écriture
légitime passe.

---

### Prix

**Pro = 12 €/mois** (9,60 € en annuel). Source unique : `lib/plans.tsx`, qui
alimente aussi l'onglet Forfait dans l'app. Ne jamais redéclarer un prix
ailleurs.

### Thème

La landing, l'auth et l'onboarding restent **en clair uniquement**. Voir le
commentaire dans `lib/theme.ts` et la fonction `resetTheme()` qui empêche le
thème sombre de fuiter. Le CSS de la landing a des couleurs en dur : un
sélecteur de thème produirait une page cassée tant qu'une passe dark complète
n'a pas été faite.

### `overflow-x: clip`, pas `hidden`

Dans `styles/globals.css`, `html` et `body` utilisent `overflow-x: clip`.
`hidden` force `overflow-y: auto` et fait de l'élément un conteneur de
défilement, ce qui **casse la barre de navigation en `position: sticky`**.

---

## Structure

```
app/
  page.tsx              landing (hero + sections, navbar + SiteFooter)
  not-found.tsx         404 du site ENTIER (hors groupe de routes)
  error.tsx             frontière d’erreur de rendu
  (marketing)/          21 pages vitrine — groupe de routes, layout commun
  (app)/                espace connecté : dashboard, inbox, tasks, calendar, settings
  api/                  routes serveur (emails, analyze, calendar, mailboxes…)
components/
  landing/nav/          barre de navigation (Navbar, MegaMenu, MobileMenu)
  marketing/            gabarits, visuels, spots, chrome de page
lib/
  brand.ts              nom, accroches, CTA
  navigation.ts         SOURCE UNIQUE : navbar + pied de page + « voir aussi » + sitemap
  content/              contenu typé des pages marketing
  plans.tsx             prix et limites
  time-saved-calcul.ts  calcul du temps économisé (pur, testé)
  time-saved.tsx        la note de méthode affichée, qui embarque <Brand />
```

### Navigation

`lib/navigation.ts` est la **seule** source des liens. Ajouter une page = une
entrée ici, et elle apparaît dans la navbar, le pied de page et le sitemap.

### Pages marketing — 5 gabarits

Répartis pour que deux pages voisines ne se ressemblent jamais :

| Gabarit | Pages |
|---|---|
| `EditorialPage` | `/produit`, `/securite`, `/securite/protection-des-donnees`, `/produit/calculateur-tjm`, `/tarifs`, `/faq`, `/contact`, `/changelog` |
| `BeforeAfterPage` | `/produit/tri-intelligent`, `/solutions/designers` |
| `DemoPage` | `/produit/resume-du-jour`, `/produit/agenda`, `/securite/donnees-gmail`, `/solutions/redacteurs-traducteurs` |
| `DayPage` | `/produit/taches`, `/solutions/developpeurs` |
| `StoryPage` | `/produit/reponses-ia`, `/solutions`, `/solutions/consultants`, `/securite/controle-de-vos-donnees` |

**Pas de grille de trois cartes identiques sous un hero.** Les listes de
sous-pages sont des listes à filets (`HubList`), pas des cartes.

### Largeurs

Tokens dans `styles/marketing.css`, portés par `.mk` (corps de page) **et**
`.mkc` (chrome : barre de navigation, pied de page, racine de la landing) :

- `--mk-max: 1440px` — largeur du **conteneur**
- `--mk-gutter: clamp(20px, 4.5vw, 64px)` — **gouttière**
- `--mk-measure: 64ch` — largeur de la **colonne de texte**

C’est la **seule** source de largeur du site public. La navbar (1200 + 48), le
pied de page (1120 + 48) et les sections de la landing (1200 + 48) avaient
chacun la leur : sur une même page, logo, titre et colonnes du pied tombaient
à 110, 214 et 254 px. Ne pas réintroduire de `max-width` en dur.

Le pied de page se pose **hors** du conteneur des gabarits — dans
`app/(marketing)/layout.tsx`, pas dans `PageTail` — sinon son bandeau
s’arrête à la gouttière au lieu d’aller d’un bord à l’autre.

Les deux sont distincts volontairement : le conteneur occupe l'écran, le texte
reste lisible. L'espace gagné sert aux visuels, apartés et illustrations.

⚠️ **Piège rencontré** : `ch` se calcule sur la police de l'élément qui le
porte. Un `max-width: 20ch` sur un conteneur à 1rem vaut ~200 px et écrase un
titre à 4rem. La mesure doit être portée par le titre lui-même.

### Palette

Tokens `--mk-*` scopés sous `.mk` et `.mkc` pour **ne pas repeindre le
dashboard**. `.mkc` ne pose que les variables (aucun fond, aucune encre) : il
sert au chrome, qui vit hors de `.mk` sur la landing.

Un seul bouton principal pour tout le site public — rayon 10 px, même forme
partout. La barre de navigation, les boutons de la landing (`heroCta`,
`planBtn`, `ctaBannerBtn`) et `PageChrome .ctaButton` la partagent : le même
libellé s’affichait en pilule `#3730A3` dans la barre et en rectangle
`#3F4A8A` dans la page, souvent à l’écran en même temps.

**La palette est définie dans `styles/globals.css` et nulle part ailleurs.**
`styles/marketing.css` ne porte plus de valeur propre : les ~100 noms `--mk-*`
sont des alias. Voir la section « Espace connecté » plus bas pour les tokens.

### Couleur : indigo + trois compagnons

La version « un seul accent indigo sur du blanc » était juste, mais froide et
plate. Trois teintes l’accompagnent — `--hue-violet`, `--hue-teal`,
`--hue-amber` — avec une règle stricte :

- Elles ne servent QUE dans des **dégradés**, des **halos** et des
  **pastilles très pâles** (`--tint-*-bg` / `--tint-*-fg`).
- **Jamais en aplat plein** à côté du bouton principal : celui-ci reste le
  seul élément saturé cliquable de l’écran.
- Un seul dégradé de marque, `--grad-brand`, réutilisé partout (boutons,
  pastilles « Recommandé », points). Trois arrêts : à deux, le milieu d’un
  indigo→violet vire au mauve sale.
- Un seul texte en dégradé sur tout le site, le chiffre de la section vitesse.

Les nappes de fond (hero, appel à l’action final) restent **sous 11 %
d’opacité** et **ne bougent pas** : au-delà elles se voient comme des taches,
et un fond qui dérive en boucle derrière un titre fatigue avant d’impressionner.

⚠️ **Filet dégradé** : toujours en `background` (`padding-box` +
`border-box`), jamais en `border-image` — ce dernier ignore `border-radius` et
ressort un cadre à angles droits sur une carte arrondie.

Les quatorze paires couleur/fond introduites sont vérifiées AA
(4,81:1 au minimum) — le script est dans la section Vérification.

---

## Espace connecté — cadre et cartes

Tokens dans `styles/globals.css`. Comme pour la vitrine, ce sont des sources
uniques : ne pas réécrire ces valeurs à la main.

| Token | Rôle |
|---|---|
| `--content-max` | largeur du contenu, portée par `<main>` **et** par la barre du haut |
| `--radius-card` | forme d'une carte de premier plan (colonne, panneau) |
| `--radius-card-sm` | bloc imbriqué, carte secondaire empilée, barre d'outils |
| `--card-pad` | gouttière intérieure d'une carte |
| `--card-gap` | écart entre deux cartes |

Le rayon asymétrique était redéclaré dans 25 fichiers avec **cinq** valeurs
(18, 20, 22, 24, 28 px) : deux cartes voisines n'avaient pas le même profil.
Une seule exception documentée, `ProductPreview` (cadre de 480 px de haut).

Règles qui vont avec :

- **Filet** : `--border` sur une carte de premier plan, `--border-light` sur
  une carte secondaire. Pas d'ombre plus marquée sur une carte que sur sa
  voisine de même rang — côte à côte, ça se lit comme un accident, pas comme
  une hiérarchie.
- **Navigation** : pastille indigo pleine pour la barre latérale principale,
  pastille teintée pour une navigation secondaire dans la page (Réglages,
  Tâches). Les deux sont visibles en même temps à l'écran.
- **Colonnes de page** : 24 px entre une colonne de navigation et le contenu,
  `--card-gap` entre deux cartes.
- Les trois colonnes du tableau de bord partagent
  `components/dashboard/card.module.css` via `composes`. Coque, en-tête et
  pied s'y trouvent — ne rien redéclarer dans les modules des cartes.
- **Pas de sélecteur de thème dans la barre du haut** : il vit dans
  Réglages → Apparence et sur `/settings/personalization`.

### Thème sombre : vraiment sombre, et neutre

Fond `#0A0A0A`, cartes `#141414`, surfaces secondaires `#1C1C1C` — trois
paliers espacés d'environ 5 % de clarté : assez pour qu'une carte se détache
du fond, trop peu pour qu'elle paraisse grise. La version précédente était un
gris **chaud** à `#1C1917` avec des cartes à `#262220` : sur un écran
lumineux, ça ne passait pas pour du sombre, ça passait pour du marron.

Neutre, là où le thème clair est chaud, et ce n'est pas une incohérence : une
teinte chaude donne de la chaleur sur un fond clair, mais du brun sale sur du
quasi-noir. Le fond n'est pas `#000000` pur non plus — du blanc sur du noir
absolu produit un halo (irradiation) qui fatigue à la lecture, et sur dalle
OLED les transitions depuis `#000` laissent une traînée. `#0A0A0A` coûte un
point de contraste et supprime les deux.

⚠️ **`--on-accent`, jamais `white` en dur.** L'accent est un indigo profond
en clair (`#4F46E5`, blanc dessus = 6,3:1) mais **éclairci** en sombre
(`#818CF8`) pour rester lisible comme couleur de lien — et le blanc dessus y
tombe à 2,98:1. C'est l'encre qui s'inverse, pas l'accent : le rabaisser
rendrait tous les liens illisibles sur le fond noir. 34 règles corrigées.

⚠️ **Ne jamais utiliser un token d'ENCRE comme fond.** Le bandeau de `/help`
posait `background: var(--color-ink)`. En sombre, `--color-ink` vaut
`#FAFAFA` : le bandeau devenait un bloc blanc portant du texte blanc, sans
aucune erreur ni avertissement. Un fond se prend dans `--bg`, `--bg-card` ou
`--bg-subtle`, qui suivent le thème dans le bon sens.

Même piège sur les éléments non textuels : une pastille d'interrupteur en
blanc dur donnait 2,98:1 sur la piste accent du thème sombre, sous le seuil
de 3:1. Elle prend `--bg-card`, qui s'inverse.

La vitrine, elle, reste claire en toutes circonstances : le garde-fou
`[data-theme='dark'] .mk, .mkc` de `styles/marketing.css` redonne les valeurs
claires — les alias `--mk-*` **et** la trentaine de tokens de base que le CSS
vitrine lit directement. Ajouter une couleur au CSS de la landing demande de
l'ajouter à cette liste, sinon elle s'inversera le temps d'une image lors
d'une navigation depuis l'espace connecté.

---

## Tâches — taxonomie et provenance

`lib/tasks.ts` est la source unique : catégories (jeu fermé de 9), priorités,
et la traduction email → tâche. Trois règles à ne pas reperdre :

- `tasks.category` ne contient QUE une valeur de `TASK_CATEGORIES`. Le nom de
  l'expéditeur va dans `tasks.source_label` (migration
  `20261002000000_tasks_category_source.sql`). Les deux vivaient dans la même
  colonne, ce qui faisait lister des contacts dans le filtre par catégorie.
- **Jamais d'upsert qui réécrit une tâche existante** depuis un email. La clé
  `(user_id, from_email_id)` entre en conflit à chaque ré-analyse : un upsert
  classique décochait les tâches déjà terminées et écrasait les modifications
  manuelles. Passer par `insertTaskSafely`, qui pose `ignoreDuplicates`.
- La priorité de la tâche tient compte de celle de l'EMAIL. L'IA ne produit
  jamais `urgent` d'elle-même : sans `resolveTaskPriority`, la ligne
  « Urgent » de /tasks restait à zéro quoi qu'il arrive.

Le prompt de `/api/analyze` décide le TYPE d'email par élimination ordonnée
(13 règles numérotées, le premier cas qui s'applique gagne). Ne pas le
retransformer en liste plate : c'est l'ordre qui tranche les cas ambigus
(facture envoyée par un client → `invoice`, pas `client_request`).

---

## Routes API : toutes emballées dans `routeJson`

`lib/api-handler.ts` enveloppe **les 18 gestionnaires** de `app/api`. Une
nouvelle route sans son `export const POST = routeJson(POSTInterne)` se repère
d'un coup d'œil — et doit l'avoir.

**Le défaut, reproduit sans modifier une ligne de code :**

```
curl -X POST /api/save-token -H 'Content-Type: application/json' -d 'pas-du-json'
→ 500, aucun Content-Type, corps VIDE
→ côté client : SyntaxError: Unexpected end of JSON input
```

Plusieurs routes faisaient `await req.json()` sans protection ; un corps
malformé suffisait. Et ce n'était pas le seul chemin : **n'importe quel
`throw` inattendu** produit la même page vide. Le client lève alors sur le
parsing, le bouton reste en « Envoi… », et le vrai problème n'est jamais
affiché — il est remplacé par une erreur qui ne parle de rien.

Après correction, la même requête rend `400 {"error":"Requête illisible."}`.

Trois règles portées par le fichier :

- **Le message renvoyé est générique.** `err.message` peut contenir un
  fragment de requête SQL, un chemin serveur ou un bout de jeton. Le détail
  va dans les journaux (`❌ POST /api/… : …`), jamais dans la réponse.
- **Un corps JSON malformé rend 400, pas 500** : c'est le client qui a tort.
- **Les deux callbacks OAuth redirigent** au lieu de rendre du JSON — ils
  sont atteints par une navigation, du JSON s'afficherait en texte brut.
  C'est l'option `surErreur`.

⚠️ Le fichier importe `NextRequest` en **`import type`** et rend un
`Response.json()` standard, pas un `NextResponse.json()`. Sans cela le
lanceur de tests de Node échoue sur `next/server`
(`ERR_MODULE_NOT_FOUND`) — et ces neuf tests sont précisément ce qui garantit
qu'un corps d'erreur reste parsable.

### Et côté client : `lib/lire-json.ts`

`routeJson` garantit qu'une route de CE projet rend du JSON. Il ne couvre pas
ce qui arrive avant ou après le code applicatif : un 502/503/504 de
l'hébergeur avec sa propre page HTML, un timeout de plateforme qui coupe la
réponse en plein milieu, un portail Wi-Fi qui intercepte la requête. Dans
tous ces cas `await res.json()` lève, la promesse n'est pas rattrapée, et le
bouton garde son « Envoi… » sans aucun message.

Les **14 appels** de l'espace connecté passent par `lireJson(res)`, qui rend
TOUJOURS un objet. Corps illisible → un `error` portant le code HTTP. Le
choix n'est pas cosmétique : les quatorze appelants suivaient déjà le motif
`json.error || 'message par défaut'`, donc un message vrai s'y insère sans
qu'un seul change de forme.

⚠️ Il lit `res.text()`, **pas** `res.json()`. Le corps d'une réponse ne se lit
qu'une fois : appeler `.json()` puis `.text()` dans un `catch` lèverait
« body stream already read » — une seconde erreur par-dessus la première.

⚠️ `JSON.parse('null')` et `JSON.parse('42')` **réussissent** sans rendre un
objet. Sans garde-fou, l'appelant ferait `json.error` sur un nombre.

⚠️ Son défaut de type est `any`, comme `res.json()`, pour que le remplacement
soit strictement additif. Avec `Record<string, unknown>`, les quatorze appels
produisaient dix erreurs de typage sur des champs jusque-là implicitement
`any` — les corriger aurait demandé d'inventer la forme de chaque réponse
dans le même commit. Passer un type explicite marche déjà :
`lireJson<{ imported?: number }>(res)`.

---

## Mesure et SEO

- `lib/perf.ts` chronomètre chaque action (`timed` / `startAction`) et observe
  les Core Web Vitals. Inerte en production sauf `NEXT_PUBLIC_PERF=1`.
  `window.__perf()` rend la synthèse dans la console.
- Le titre d'onglet est composé par `title.template` du layout racine. Les
  pages passent un titre **nu** — y ajouter « — Sveltly » le double.
- `app/page.tsx` est une coquille SERVEUR qui porte les métadonnées et le
  JSON-LD ; la landing interactive vit dans `app/LandingPage.tsx`. Ne pas
  remettre `'use client'` sur `app/page.tsx` : la page perdrait sa canonique,
  son Open Graph et ses données structurées.
- `lastModified` du sitemap est figé (`CONTENT_LAST_MODIFIED`). Le remettre à
  `new Date()` annonce à Google que les 21 pages changent à chaque requête —
  le signal finit ignoré. À mettre à jour quand le contenu change vraiment.

### Budget de tokens Groq — à surveiller à chaque modification du prompt

Le palier gratuit impose **200 000 tokens par JOUR** (en plus de la limite par
minute). C'est la limite qui mord réellement — message relevé sur ce projet :

```
on tokens per day (TPD): Limit 200000, Used 195614, Requested 4587
```

Les deux limites comptent le prompt + les emails + les **max_tokens réservés**,
pas les tokens réellement produits.

| | avant | après |
|---|---|---|
| prompt système | ~4 900 tokens | **~2 180** |
| requête de 3 emails | ~8 800 | **4 587 (mesuré)** |
| emails analysables/jour | ~68 | **~130** |

Au-delà, l'analyse s'arrête au milieu d'une synchro et les emails restent
`pending`. Si vous étoffez le prompt (nouvelles règles, exemples), **mesurez** :
`usage.prompt_tokens` de la réponse Groq dit la vérité, pas l'intuition. La
prose explicative coûte le même prix que les règles — les justifications
vivent dans les commentaires du code, jamais dans le prompt.

**Le levier décisif est ailleurs : ne jamais réanalyser.**
`lib/email-analysis-store.ts` conserve le résultat de chaque analyse en base
(table `email_analyses`). Avant, le seul cache était une Map en mémoire de
5 minutes qui disparaissait à chaque démarrage à froid — donc quasiment
toujours en production : les mêmes emails repayaient leur analyse plusieurs
fois par jour. Un email analysé une fois ne l'est désormais plus jamais, sauf
si le ton ou la langue de réponse change (mémorisés avec l'analyse).

Seul le RÉSULTAT est stocké, jamais le corps de l'email : le dupliquer
durablement changerait la nature des données conservées, ce qui demande une
décision explicite et une mise à jour de la politique de confidentialité.

**Le deuxième levier : ne pas tout avaler à l’inscription.**
Le quota de 200 000 tokens est celui de l’APPLICATION, une seule clé, tous
comptes confondus. Une première synchro à 300 emails coûte donc
300 × 1 529 ≈ **459 000 tokens — 2,3 jours de budget dépensés par un seul
nouvel inscrit**, et le deuxième inscrit de la semaine n’avait plus de
produit : sa synchro s’arrêtait sur la limite quotidienne et ses emails
restaient `pending` pendant des jours.

Le plafond est à **150** (`lib/sync-window.ts`, partagé avec Outlook qui en
portait une copie), soit **~229 000 tokens par inscrit**.

⚠️ **Ce chiffre dépasse le budget quotidien de 200 000 tokens.** C'est assumé
et documenté dans `lib/sync-window.ts` : le plafond est passé par 60, calibré
sur un volume d'inscriptions *supposé*, alors que la consommation réelle
mesurée est de ~10 000 tokens/jour (159 analyses en 24 jours), soit **5 % du
budget**. La prudence se payait sur la seule chose qu'un produit ne peut pas
refaire : la première impression.

La contrepartie à ne pas perdre de vue **le jour du lancement public** : un
seul nouvel inscrit dont la boîte contient 131 emails ou plus sur 7 jours
épuise la journée pour TOUT LE MONDE, et sa propre synchro s'arrête en
chemin, emails `pending`. Tant que les inscriptions se comptent sur les
doigts d'une main, c'est sans effet. Au-delà, deux leviers, dans cet ordre :
passer Groq en palier payant (le budget cesse d'être la contrainte), ou
redescendre le plafond. **Surveiller la consommation quotidienne réelle est
ce qui tranche, pas l'intuition** — dans les deux sens.

La **fenêtre reste à 7 jours** : les
deux fournisseurs rendent les messages du plus récent au plus ancien, donc
sur une boîte active c’est le plafond qui mord en premier et la fenêtre ne
coûte rien de plus — et côté Outlook elle s’applique à CHAQUE synchro, faute
de delta, donc la raccourcir ferait perdre des emails.

Les trois leviers suivants, par ordre de rendement : taille du prompt · `maxTokensFor`
(réservation dimensionnée sur le lot, pas forfaitaire) · `EMAIL_CHARS_FOR_ANALYSIS`.

### Le quota mensuel compte des RÉPONSES, pas des emails

`aiRepliesPerMonth` (50 au forfait Gratuit) ne doit décompter que les emails
qui reçoivent une vraie réponse — voir `countBillableReplies` et
`NO_REPLY_EMAIL_TYPES` dans `/api/analyze`. Une pub, une newsletter, un spam
ou une notification reçoit un brouillon qui dit « Aucune réponse nécessaire » :
la facturer contredit la page Tarifs, qui promet « 50 réponses IA par mois ».

Le compteur s'incrémentait du nombre d'emails ANALYSÉS. Cas réel relevé sur un
compte de test : **51/50 consommés**, essentiellement sur des notifications
Google, un code 2FA Instagram et une promo ChatGPT — zéro réponse réelle.
Le tri, les résumés et la détection de tâches restent gratuits pour ces types.

⚠️ **L’unité facturée n’est donc PAS l’unité qui coûte**, et c’est assumé :
une pub analysée consomme ses ~1 529 tokens sans faire bouger le compteur.
Facturer une newsletter comme une « réponse IA » contredirait la page
Tarifs — la décision reste celle-ci. Mais elle a une conséquence : **rien
dans le forfait Gratuit ne borne le coût d’un utilisateur**. Aujourd’hui
c’est le quota Groq global qui s’en charge. Le jour où ce quota est levé
(palier payant), plus rien ne le fait : il faudra alors un second compteur,
sur les emails ANALYSÉS, affiché comme tel à côté des 50 réponses.

---

### Deux règles tirées de mesures Lighthouse réelles

**1. Rien au-dessus de la ligne de flottaison ne part à `opacity: 0`.**
`Reveal` (landing et marketing) révèle au défilement en partant de
`opacity: 0`. Appliqué au `h1`, cela rend la page vide pour Google jusqu'à
l'hydratation : LCP mesuré à **11,9 s** sur la page d'accueil, dont 11,4 s de
« render delay ». Utiliser la prop **`immediate`** sur le hero — opaque dès le
HTML du serveur, entrée animée sur la seule translation. Ne jamais animer
l'opacité d'un contenu visible d'emblée.

**2. Les images passent par `next/image`.**
`public/logo.png` fait 1536×1024 pour 1 Mo et s'affiche à 32 px. En `<img>`
brute, ce mégaoctet partait tel quel — et `app/icon.png` / `app/apple-icon.png`
en étaient deux copies, servies telles quelles par Next (le dossier `app/`
n'est pas optimisé : ces fichiers doivent être physiquement petits).
Poids total de la page d'accueil : **2 580 Ko → 394 Ko**.

Scores mesurés (`npm run build` + `npm run start`, Lighthouse mobile) :

| Page | Perf | A11y | Bonnes pratiques | SEO | LCP |
|---|---|---|---|---|---|
| `/` | 87 | 100 | 100 | 100 | 3,6 s |
| `/produit` | 95 | 100 | 100 | 100 | 2,7 s |
| `/faq` | 90 | 100 | 100 | 100 | 3,5 s |
| `/tarifs` | 89 | 100 | 100 | 100 | 3,7 s |

Trois corrections ont porté ces chiffres, toutes trouvées en mesurant plutôt
qu'en devinant :

1. **Police variable plutôt que graisses statiques.** Déclarer
   `weight: ['400','500','600']` et `style: ['normal','italic']` faisait
   télécharger six fichiers, **113 Ko** — deuxième poste de la page après le
   JavaScript. Sans `weight`, `next/font` prend la police variable : un seul
   fichier, 62 Ko au total. L'italique est partie avec ; le mot mis en avant
   dans le titre du hero garde son dégradé, qui portait déjà l'emphase.
2. **Space Grotesk en `preload: false`.** Elle ne sert qu'au mot « Sveltly »
   (`Brand.tsx`, `Logo.tsx`) mais occupait 48 Ko du chemin critique,
   préchargée avant le texte que le visiteur vient lire.
3. **La landing est un composant SERVEUR.** Un seul `useState` — la bascule
   mensuel/annuel des tarifs — suffisait à faire partir toute la page au
   navigateur : hero, étapes, fonctionnalités, sécurité, FAQ, appel à
   l'action. Il vit désormais dans `components/landing/PricingSection.tsx`.
   **Ne pas remettre `'use client'` sur `app/LandingPage.tsx`.**

### Vérifier une couleur sur UNE surface ne suffit pas

Lighthouse est tombé à 89 en accessibilité sur un seul texte : la ligne de
copyright du pied de page, à 4,39:1. `--text-muted` avait été vérifié sur le
fond de page (`#FAFAF9`, 4,59:1) — mais pas sur `#F5F5F4`, la surface la plus
sombre du système clair, qui porte le bandeau du pied et la barre latérale.
Un token d'encre doit passer AA sur **toutes** les surfaces où il peut
atterrir, pas sur celle qu'on avait en tête en l'écrivant.

Même passe : un `<ol>` dont les enfants directs étaient des `<div>` (chaque
carte était enveloppée dans un `Reveal`, qui insère un div) n'est plus une
liste pour un lecteur d'écran. Une cascade d'entrée se fait en CSS sur les
`:nth-child`, pas en enveloppant chaque `<li>`.

Testé et **écarté** : `experimental.cssChunking: 'strict'`. Mesuré à 85 contre
86 — plus de requêtes, aucun gain. Ne pas le réintroduire sans le remesurer.

### Deux règles pour une animation qui boucle

Tirées d'un vrai défaut : la page « sautait » à chaque tour de l'aperçu
produit du hero (`ProductPreview`, boucle de 9 s).

**1. Le keyframe 100 % doit être identique au 0 %.** Une animation infinie
repasse de 100 % à 0 % en UNE image, sans transition. Les cinq séquences se
terminaient sur l'état « visible » et repartaient de « caché » : tout
disparaissait d'un coup à chaque bouclage. Elles finissent maintenant sur
l'état de départ, après un fondu de sortie de 12 % de la boucle.

**2. Ne jamais animer une propriété de mise en page.** L'arrivée de l'email
animait `max-height` de 0 à 92 px. Au bouclage, la ligne retombait à zéro en
une image et tout ce qui se trouvait dessous remontait de 92 px — c'était ça,
le saut. Seuls `opacity` et `transform` sont composés par la carte graphique
et ne déclenchent aucun recalcul. Mesuré après correction : **CLS 0**, aucun
élément décalant la page.

Corollaire : ces deux règles s'opposaient à la façon dont `prefers-reduced-motion`
était géré ici — on comptait sur le fait que le dernier keyframe était l'état
visible et que la règle globale ramenait la durée à ~0. Les deux besoins sont
désormais **séparés** : `ProductPreview.module.css` porte son propre bloc
`@media (prefers-reduced-motion: reduce)` qui coupe les animations et pose
l'état final à la main. La boucle est alors libre de se refermer proprement.

### Deux mots ne se fondent pas l'un dans l'autre

Le mot tournant du titre (`HeroWord`) changeait par à-coups. Trois causes, et
la durée était la moins importante des trois.

**1. Une courbe d'entrée ne convient pas à un fondu.** `--ease` vaut
`cubic-bezier(0.2, 0, 0, 1)` : une sortie très sèche, juste pour un élément
qui apparaît — partir vite, se poser doucement. Sur un fondu, elle fait faire
à l'opacité presque tout son chemin dans les cent premières millisecondes :
le changement paraît instantané quelle que soit la durée écrite. Pour une
transformation sans début ni fin marqués, prendre une courbe **symétrique**
(easeInOutSine, `cubic-bezier(0.37, 0, 0.63, 1)`).

**2. Le fondu croisé est fait pour des images, pas pour du texte.** Les deux
mots se chevauchaient à mi-opacité : deux textes différents au même endroit,
chacun à moitié lisible. Allonger le fondu ne faisait que montrer la bouillie
plus longtemps. La forme juste est un **relais** — le mot sortant va jusqu'à
l'opacité 0, puis le suivant entre — avec un recouvrement de l'ordre de
100 ms par les seules queues des deux courbes : la ligne n'est alors ni
double ni vide. Les nappes de fond (`HeroAmbience`), elles, se croisent bien :
ce sont des lumières, pas des signes à lire.

**3. Un flou de sortie vaut mieux qu'une opacité seule.** Net jusqu'à sa
dernière image, un mot se détache du fond jusqu'au bout : il disparaît. Flouté
en partant, il se dissout.

Le piège se voit en figeant la boucle, pas en la regardant tourner :
`document.getAnimations()`, filtrer sur la durée, `pause()` puis
`currentTime`. ⚠️ Ne pas tenter de repositionner une animation en cours avec
un `animation-delay` négatif posé en ligne : le délai décale la timeline de
l'effet, et le `currentTime` ne correspond plus à ce qu'on croit lire.

### ⚠️ Le score d'accessibilité oscille, et c'est une limite de la mesure

Lighthouse échantillonne **une seule image**. L'aperçu du hero contient des
fondus : pendant un fondu, l'opacité partielle rapproche l'encre du fond, et
axe relève un contraste faible sur un état purement transitoire. Mesuré sur
quatre passes consécutives, sans aucune modification entre elles : 100, 96,
100, 100.

Ce n'est pas un échec WCAG — les états transitoires d'une animation n'en
relèvent pas, et le bloc entier est `aria-hidden` parce qu'il est décoratif.
Les valeurs **stabilisées** sont confortables : 7,6:1 pour le résumé, 8,9:1
pour sa pastille. Et c'est inhérent : tout fondu sur une zone contenant du
texte rend une mesure sur une seule image non fiable, quelle que soit la
couleur choisie.

Avant de chasser un `color-contrast` signalé sur `ProductPreview`, **relancer
la mesure** : s'il n'apparaît pas à tous les coups, c'est l'artefact. S'il
apparaît systématiquement, c'est un vrai défaut.

---

## Les pages d’erreur vivent à la RACINE de `app/`

`app/not-found.tsx` et `app/error.tsx` ne peuvent pas vivre dans
`(marketing)/` : un groupe de routes ne capture pas les URL inconnues du
site. Le chrome de la vitrine (classe `mkc`, barre, pied de page) y est donc
remonté à la main — c’est la seule duplication du layout marketing, et elle
est voulue.

Sans eux, Next servait ses écrans par défaut : « 404: This page could not be
found. » et « Application error: a client-side exception has occurred », en
**anglais**, sans navigation ni issue, sur un site intégralement en français.

Deux règles qui s’y appliquent comme partout :

- `error.tsx` n’affiche **jamais** `error.message` — il peut porter un chemin
  serveur ou un fragment de jeton. Il montre `error.digest`, qui est aussi
  dans les journaux serveur et permet de relier les deux. Même règle que
  `lib/api-handler.ts`.
- Les couleurs passent par `var(--mk-*, var(--token-app))` : avec un repli sur
  la palette de l’application, la page reste lisible même si
  `styles/marketing.css` n’est pas chargée.

## Un réglage promettait ce que le code ne fait pas

Trouvés en vérifiant, champ par champ, que CHAQUE préférence écrite par
Réglages est relue quelque part. La méthode vaut d'être refaite après tout
ajout de réglage :

```bash
# pour chaque colonne écrite par app/(app)/settings/page.tsx
grep -rl "<colonne>" --include=*.ts --include=*.tsx app lib components   | grep -v "settings/page.tsx"
```

**`auto_decline_outside_hours`** — « Refuser automatiquement hors
disponibilités », interrupteur **éteint** par défaut, relu par personne. Et le
comportement décrit est déjà celui de Sveltly, **sans condition** :
`findFreeSlot` ne cherche qu'entre `workStart` et `workEnd`, et `fits()` refuse
tout créneau qui en sort. Éteint par défaut, il disait donc l'inverse de la
vérité : on croyait devoir l'activer pour être protégé. La règle est
désormais énoncée, pas déguisée en option.

⚠️ **Un réglage allumé par défaut qui ne produit rien est la forme la plus
coûteuse du mensonge produit** : l'utilisateur ne découvre le manque qu'en
constatant l'absence, et il en conclut que le produit est cassé. Un réglage
qui déguise une règle permanente en option est le même défaut à l'envers.

### Le digest quotidien a été SUPPRIMÉ

`email_digest_enabled` / `digest_send_hour` pilotaient un « Résumé par email »
actif et allumé par défaut que personne n'a jamais pu recevoir : la fonction
Edge lisait `public.emails`, table que l'application n'écrit JAMAIS ; elle
expédiait depuis l'adresse de test de Resend ; aucune tâche planifiée ne
l'appelait.

Le faire marcher aurait exigé de **persister des métadonnées d'emails**
(expéditeur, objet, priorité) — ce qui change la nature des données
conservées et impose une mise à jour de la politique de confidentialité.
Décision prise : abandon. `supabase/functions/daily-digest` et
`supabase/config.toml` sont supprimés, la ligne de Réglages aussi.

⚠️ **Les deux colonnes restent en base**, inutilisées. Les supprimer demande
une migration destructive pour un gain nul. Mais Resend a disparu de la liste
des sous-traitants de la politique de confidentialité, où il n'avait plus
rien à faire — un sous-traitant déclaré qui ne traite rien est une inexactitude
au sens du RGPD.

## Conformité RGPD — ce qui a été comblé

Trois manques, tous relevés en relisant la politique contre le code :

**Les transferts hors UE n'étaient nulle part.** La base est en Irlande
(`eu-west-1`, vérifié), mais **le contenu des emails part chez Groq, Inc.,
société américaine** — c'est la donnée la plus sensible du produit. L'article
13.1.f impose d'en informer. Le mot « transfert » n'apparaissait que dans la
section Google, à propos d'autre chose. Section `transferts` ajoutée.

**La base légale n'était pas indiquée** (art. 13.1.c). Section ajoutée :
exécution du contrat pour le service, consentement pour l'accès Gmail,
obligation légale pour la comptabilité à venir.

**Le droit d'opposition manquait** à la liste des droits (art. 21), et le
délai de réponse d'un mois n'était pas annoncé.

⚠️ **Ce qui reste à faire, et qui ne dépend pas du code** : conclure un
accord de sous-traitance (DPA) avec Groq, Supabase et Vercel, et tenir un
registre des traitements. La politique décrit maintenant la réalité ; elle ne
remplace pas ces documents.

## Les noms de mois s’écrivent en minuscule

`text-transform: capitalize` met une majuscule à **chaque mot**.
`toLocaleDateString('fr-FR', { weekday, day, month })` rend
« vendredi 6 novembre » ; la règle CSS en faisait « Vendredi 6 **N**ovembre ».

La bonne forme est `::first-letter`, qui ne touche que l’initiale de la
ligne. Corrigé sur les deux endroits MULTI-MOTS (`AgendaTimeline`,
`EventList`). Les deux autres `capitalize` du dépôt portent sur un mot
unique (titre de mois, pastille de catégorie) : le résultat y est identique,
ils restent.

## Mise en production — ce qui est branché, et le piège qui a coûté le plus

**Sveltly est en ligne sur `https://sveltly.com` depuis le 8 novembre 2026**
(Vercel, branche `master`). Vérifié sur le domaine réel : les six en-têtes
de sécurité et la CSP, la canonique, les 23 URL du sitemap, le
`Disallow: /api/`, la 404 personnalisée, 26 pages sans un lien cassé, et la
chaîne complète inscription → connexion Google → tableau de bord.

Les URI de redirection sont déclarées côté Google pour `sveltly.com` comme
pour `localhost` — testé en interrogeant directement l'écran de consentement
Google, qui rend `redirect_uri_mismatch` quand une URI n'est pas enregistrée.

### ⚠️ La liste blanche Supabase est à correspondance EXACTE, et elle échoue en silence

Deux pannes d'affilée sont venues du même écran, *Authentication → URL
Configuration*, et **aucune des deux n'a produit le moindre message d'erreur** :

1. `Site URL` restée sur `http://localhost:3000` → après la connexion Google,
   le navigateur affichait « ce site est inaccessible ». Rien ne tournait sur
   le port 3000. Tant qu'un serveur local tourne, le défaut est invisible.
2. `Site URL` corrigée mais `Redirect URLs` vide → la connexion renvoyait sur
   la **page d'accueil**. Supabase refuse un `redirect_to` absent de la liste
   et **retombe sur `Site URL` sans rien dire**.

`Site URL` n'autorise AUCUNE de ses sous-pages : la correspondance porte sur
l'URL entière, chemin compris. Les quatre entrées nécessaires sont exactement
celles que le code demande, et rien d'autre :

```
https://sveltly.com/auth/callback          login, register, onboarding
https://sveltly.com/auth/reset-password    mot de passe oublié
http://localhost:3000/auth/callback        développement
http://localhost:3000/auth/reset-password  développement
```

**Toute nouvelle valeur de `redirectTo` dans le code doit être ajoutée ici**,
sinon elle tombera sur la page d'accueil sans que rien ne le signale.

Le diagnostic qui tranche en cinq secondes : taper `/dashboard` à la main. Si
le tableau de bord s'affiche, la session est valide et seule la redirection
est en cause — `app/auth/callback` n'envoie JAMAIS vers `/`, uniquement vers
`/dashboard` ou `/auth/callback/client`. Atterrir sur l'accueil prouve donc
que le callback n'a pas été atteint du tout.

## Tester le rendu TÉLÉPHONE — Playwright, puis `public/banc-mobile.html`

**La bonne méthode est désormais Playwright**, qui ouvre un vrai viewport de
téléphone (`isMobile`, `hasTouch`, `deviceScaleFactor`, user-agent mobile) —
ce que ni la fenêtre pilotée à distance ni l'iframe ne savent faire
complètement. Le navigateur empaqueté n'est pas téléchargé ici : lancer avec
**`channel: 'chrome'`**, qui prend le Chrome du système.

Cinq règles tirées de la première passe réellement menée au téléphone, qui
a trouvé des défauts que toutes les passes précédentes avaient manqués :

**1. La sonde de débordement est AVEUGLE là où ça casse le plus.** Elle exclut
les descendants d'un conteneur en `overflow-x: auto/scroll` — c'est
indispensable (sinon les barres d'onglets volontaires de `/settings` et
`/tasks` remontent en faux positifs), mais ça rend invisible **tout** ce qui
vit sous ces barres. `/tasks` était totalement inutilisable au téléphone
— titres de tâches, champ de recherche et bouton « Nouvelle tâche » hors
écran — avec **zéro débordement signalé**. C'est la capture d'écran qui l'a
montré. Mesurer ET regarder, jamais l'un sans l'autre.

⚠️ **Et elle a un second angle mort : elle compare au VIEWPORT, pas au
parent.** Un élément peut déborder de sa carte sans jamais toucher le bord de
l'écran — rien ne le signale alors, alors que ça se voit immédiatement à
l'œil. Cas réel : les groupes Ton et Langue du panneau de réponse sortaient
du panneau de **5 px à 390** et de **35 px à 360**, bord droit à 328 px sur
un écran de 390. Zéro débordement signalé. Quand un bloc a un cadre visible
(carte, panneau, encadré), le mesurer **contre son parent**.

**2. Dans l'espace connecté, `<html>` ne défile JAMAIS.** Le conteneur de
défilement est `<main>` (`.content`, components/layout/AppLayout.module.css).
Donc `document.documentElement.scrollHeight` vaut toujours la hauteur de
l'écran, et une capture `fullPage` de Playwright ne rend que le PREMIER
écran — en laissant croire que toute la page y tient. Il faut piloter
`document.querySelector('main').scrollTop` et capturer écran par écran.

**3. Une mise en page de bureau à hauteur fixe s'effondre au téléphone.**
Deux cas trouvés, même cause : un conteneur en `height: 100%` +
`overflow: hidden` dont un enfant élastique absorbe toute la compression.
Sur `/dashboard`, il restait **68 px pour les trois cartes** et la première
était peinte sur 12 px pendant que son contenu en faisait 199. Dans le
lecteur d'email, le corps du message tombait à **48 px pour 350 px de texte**
pendant que le panneau de réponse IA en occupait **506**. Au téléphone, ces
pages doivent défiler d'un seul tenant.

**5. `100vh` ment sur un téléphone — utiliser `100dvh`.** `100vh` vaut la
hauteur de l'écran **sans** les barres du navigateur : c'est voulu par la
spécification (pour qu'une page ne se redimensionne pas pendant qu'on la fait
défiler), mais ça rend une boîte à hauteur fixe **plus haute que ce qu'on
voit**. Tout ce qui est posé en bas d'une telle boîte tombe sous la barre du
bas. Cas réel : la carte de profil et le bouton **Se déconnecter**, en pied de
la barre latérale (`position: fixed`, `height: 100vh`), étaient inatteignables
au téléphone. Cinq endroits corrigés — barre latérale, cadre de l'app,
`<main>`, boîte de réception, pages légales — en gardant `100vh` sur la ligne
précédente comme repli.

⚠️ **`env(safe-area-inset-*)` vaut ZÉRO ici**, et c'est délibéré : il faut
`viewport-fit=cover` dans le `<meta viewport>` pour qu'il rende autre chose.
Sans `cover`, le navigateur garde déjà la page à l'écart de l'indicateur
d'accueil ; avec, la page passerait **dessous** et il faudrait des marges de
sécurité partout, en haut comme sur les côtés en paysage. La règle qui existe
dans `MobileMenu.module.css` est donc inerte aujourd'hui — ne pas la lire
comme une protection en place.

⚠️ **Le minificateur pourrait supprimer la seconde déclaration** comme un
doublon, et emporter `dvh` sans rien dire. Vérifié dans le CSS livré après
build : `.app-layout_layout__…,.app-layout_main__…{display:flex;height:100vh;height:100dvh}`
— les deux survivent, et les règles identiques sont fusionnées en une liste
de sélecteurs (ce qui fait qu'une recherche naïve ne trouve que le DERNIER
sélecteur de la liste).

**4. Un écran tactile n'a ni survol ni glisser-déposer HTML5.** Un contrôle
en `opacity: 0` révélé par `:hover` n'apparaît jamais (le bouton Supprimer de
`/tasks` : une tâche ne pouvait pas être supprimée depuis un téléphone), et
les événements `dragstart`/`drop` ne sont émis par aucun toucher, ni iOS ni
Android (la poignée de réordonnancement promettait un geste impossible).
Chercher `:hover` et `draggable` à chaque passe mobile.

⚠️ **Et le défaut le plus instructif n'était pas une mise en page.** Le
bandeau de `/help` portait du texte **blanc en dur sur un fond devenu blanc** :
invisible, donc jamais relu — et il annonçait « Notre équipe répond sous 24h »,
une promesse de délai retirée partout ailleurs du site (voir la section sur le
délai de réponse). Du texte invisible échappe à la règle d'honnêteté du contenu
par construction : **une correction de contraste peut révéler une fausse
affirmation**, et c'est l'occasion de la relire.

---

L'ancien banc en iframe reste utilisable pour un coup d'œil rapide sans
Playwright. Le mobile était auparavant invérifiable pour une raison bête :
la fenêtre de Chrome pilotée à distance est **maximisée et refuse de se
redimensionner**. Chaque passe se concluait par « je n'ai pas pu le voir ».

Une **iframe a son propre viewport** : les media queries s'y déclenchent pour
de vrai. `public/banc-mobile.html` charge donc n'importe quelle page du site
dans trois iframes — 360, 390 et 768 px — et expose `mesurer()` en console.

⚠️ `X-Frame-Options: DENY` l'interdisait. Il est devenu **production
seulement** (next.config.js), et la protection ne baisse pas : la CSP de
production porte `frame-ancestors 'none'`, qui fait le même travail et que
les navigateurs modernes appliquent en priorité. Vérifié après coup : l'en-tête
est bien de retour sur le build de production.

### La mesure qui ment

`html` et `body` portent `overflow-x: clip` (voir plus bas). Donc
`scrollWidth > clientWidth` **ne détecte JAMAIS un débordement** : le contenu
n'est pas poussé hors de l'écran, il est **coupé en silence**. C'est comme ça
que la grille bento a pu perdre la moitié de son texte sur un téléphone sans
que rien ne le signale.

La bonne sonde parcourt les éléments et compare `getBoundingClientRect().right`
au viewport, **en excluant uniquement les ancêtres en `overflow-x: auto/scroll`**
— jamais `body` ni `html`, sinon leur `clip` rend la sonde aveugle et tout
paraît propre. Deux faux positifs ont été écartés comme ça (`/settings` et
`/tasks`, dont les barres d'onglets défilent volontairement).

### ⚠️ `grid-template-columns: 1fr` est un piège

`1fr` vaut `minmax(auto, 1fr)`, et ce `auto` est un **plancher** : la colonne
ne peut pas descendre sous la largeur min-content de son contenu. Avec du
texte en `nowrap` ou une maquette dense dedans, la colonne pousse la grille
hors de l'écran. Mesuré sur l'accueil à 390 px : **grille de 341 px, colonne
de 420 px**.

`minmax(0, 1fr)` retire le plancher. Les 9 déclarations de
`app/page.module.css` sont corrigées. Le commentaire de `.bentoBig`
documentait déjà ce piège pour sa grille INTERNE — il manquait sur les
grilles externes, qui sont précisément celles que le téléphone casse.

### La boîte de réception montre UNE colonne au téléphone

Sous 760 px, elle restait sur deux colonnes : une liste de 280 px et un
lecteur qui sortait de l'écran. La règle existante ne masquait que le
panneau IA.

`.detailOuverte` est posée par `page.tsx` sur **`selectedId`**, pas sur
l'email effectivement affiché : sur grand écran le premier de la liste est
sélectionné d'office, et sans cette distinction le téléphone aurait ouvert un
lecteur que personne n'a demandé, dès le chargement.

Le bouton « Tous les emails » (`EmailDetail`) n'existe qu'en dessous de ce
même seuil, et il fait enfin servir la prop `onClose` — déclarée et reçue
depuis toujours, appelée par personne.

## Pièges connus

- **Seuils adaptatifs** : 880 px partout (gabarits, pied de page) sauf la
  barre de navigation, à **1040 px** — son contenu est incompressible (898 px
  mesurés, 1024 avec les icônes de réseaux sociaux, qui disparaissent donc
  sous 1180 px). `MegaMenu` et `MobileMenu` doivent suivre ce même 1040,
  sinon le burger s’affiche sans rien ouvrir.
- **`npm run build` pendant que `npm run dev` tourne** corrompt le cache du
  serveur de dev (`Cannot find module './XXXX.js'`). Remède : tuer node,
  supprimer `.next`, relancer.
- **Révélation au défilement** : les blocs partent à `opacity: 0` et sont
  dévoilés par `IntersectionObserver`. Un `<noscript>` dans
  `app/(marketing)/layout.tsx` les rend visibles sans JavaScript.
- **Onglet en arrière-plan** : `IntersectionObserver` et `requestAnimationFrame`
  sont suspendus. Les captures montrent alors des sections vides — c'est un
  artefact de test, pas un bug.
- **PowerShell** : `$pid` est une variable réservée. Les apostrophes droites
  dans des chaînes TS générées cassent la compilation ; utiliser `’` (U+2019).

---

## Sécurité des dépendances

`npm audit` est passé de **12 vulnérabilités (2 critiques, 4 hautes)** à
**8 (0 critique, 1 haute)**, par simples correctifs de patch dans le même
majeur — aucune montée de version risquée.

Les deux critiques touchaient le cœur du produit :

- **DOMPurify** 3.4.13 → 3.4.17. C'est lui qui assainit le HTML des emails
  (`components/inbox/EmailDetail.tsx`). Un contournement du nettoyage est
  exactement le scénario contre lequel il est là. La défense en profondeur
  tenait quand même — l'iframe n'a pas `allow-scripts` — mais on ne compte
  pas sur la seconde barrière.
- **Next** 15.5.26 → 15.5.29, empoisonnement de cache sur les pages SSG/ISR.
  Le site en génère 61.

⚠️ **Ce qui reste exige Next 16**, une montée MAJEURE : un `postcss` haut
(XSS via `</style>` non échappé dans son sérialiseur, atteignable seulement
avec du CSS non fiable — tout le CSS d'ici est de première main) et six
`@typescript-eslint` modérés, qui ne tournent qu'au lint. À décider
séparément, et à tester : `next lint` disparaît avec la 16, mais ce projet
l'a déjà quitté pour ESLint en direct.

---

## Chantiers ouverts

- **Stripe** — **écrit et éprouvé en mode TEST, pas encore en production.**
  Checkout **hébergé** (l'utilisateur part sur une page Stripe et revient) :
  aucun champ de carte sur sveltly.com, donc obligation PCI au niveau le plus
  léger, et 3D Secure, TVA, reçus et relances d'échec laissés à Stripe.

  Trois routes, toutes emballées dans `routeJson` : `checkout`, `portal`,
  `webhook`. Le **webhook est le SEUL endroit qui écrit `plan`** — il passe en
  `service_role`, le rôle exempté par le déclencheur.

  ⚠️ **`past_due` garde le Pro**, et c'est une décision, pas un oubli. Stripe
  réessaie pendant plusieurs jours ; le cas courant est une carte qui vient
  d'expirer. Couper au premier échec sanctionnerait quelqu'un qui a payé onze
  mois d'affilée. L'accès ne s'arrête qu'en `unpaid`/`canceled`. La règle
  ressemble à un bug pour qui relit `STATUTS_PRO` sans ce contexte, d'où le
  test de `tests/stripe.test.ts` qui échouera plutôt que de laisser
  « corriger » ça en silence.

  ⚠️ **Ne jamais construire le client Stripe au chargement du module.** Le SDK
  lève « Neither apiKey nor config.authenticator provided » À L'IMPORT quand
  la clé manque : tout fichier important `lib/stripe.ts` planterait avant sa
  première ligne — y compris un test qui ne veut que la fonction pure, et une
  route déployée avant que les clés ne soient posées. D'où `getStripe()`,
  paresseux. Défaut trouvé par le test, pas par la relecture.

  ⚠️ **Le webhook ne doit JAMAIS appeler `req.json()`.** La signature porte
  sur les octets exacts : parser puis re-sérialiser change les espaces et
  l'ordre des clés, et la vérification échoue toujours — avec un message qui
  fait croire à une mauvaise clé. Et une signature invalide rend **400, pas
  500** : Stripe réessaie des jours sur une 5xx.

  ⚠️ **Les quatre colonnes Stripe sont en lecture seule depuis le client**
  (migration `20261124000000`), au même titre que `plan`. Sans ce verrou, un
  navigateur pouvait se rattacher au `stripe_customer_id` d'un autre compte —
  ce qui ouvrait **le portail de facturation d'un tiers**, donc ses factures,
  son adresse et son moyen de paiement.

  ⚠️ **Les prix viennent de `lib/plans.tsx`**, lu au moment de créer les
  tarifs Stripe. Les retaper aurait permis à Stripe et à `/tarifs` de diverger.

  **Ce qui reste pour encaisser réellement** : poser `STRIPE_SECRET_KEY`,
  `STRIPE_PRICE_PRO_MONTHLY`, `STRIPE_PRICE_PRO_ANNUAL` et
  `STRIPE_WEBHOOK_SECRET` chez Vercel en mode **live**, déclarer le point de
  terminaison `https://sveltly.com/api/stripe/webhook` dans Stripe, recréer
  produit/tarifs/portail en mode live (ils ne traversent pas depuis le test),
  et **avoir un SIRET et des mentions légales** — encaisser sans entreprise
  déclarée vous expose.

  ⚠️ **Tant que ces clés ne sont pas posées, `/tarifs` et `/faq` ont RAISON**
  de dire que le paiement en ligne n'est pas branché : les routes rendent 503
  avec un message lisible. Ne corriger ces phrases **qu'une fois le mode live
  actif** — les changer avant rendrait le site faux, ce qui est exactement ce
  que la règle d'honnêteté du contenu interdit.
- ~~**Historique des migrations désaccordé**~~ — **réconcilié**. Il y avait
  14 migrations distantes sans fichier local et 4 fichiers locaux absents de
  l'historique distant, zéro qui concordait. `db push` répond maintenant
  « Remote database is up to date », et le flux normal est rétabli.

  ⚠️ La réparation que propose la CLI **marque tout sans rien vérifier**.
  Chaque migration a donc été contrôlée par son EFFET en base avant d'être
  déclarée appliquée — la colonne, la table ou le déclencheur qu'elle crée.
  C'est la seule façon honnête de remplir une table d'historique.

  **`npx supabase db query --linked`** exécute du SQL sur le projet lié via
  l'API de gestion : ni Docker, ni mot de passe. `db pull` et `db dump`
  exigent toujours Docker, mais ce n'est plus gênant — l'instantané du schéma
  est dans le dépôt. Voir `supabase/schema/README.md`, qui raconte aussi les
  **trois tests faux d'affilée** par lesquels le verrou de facturation a
  semblé inopérant.

- ~~**Export de données**~~ — **il existait déjà**, dans Réglages → Sécurité →
  Vos données. Le site affirmait le contraire à trois endroits (`/faq` deux
  fois, la FAQ de `/securite/controle-de-vos-donnees`), et envoyait
  l'utilisateur écrire un email alors qu'un bouton faisait le travail.

  La règle d'honnêteté du contenu vaut **dans les deux sens** : sous-annoncer
  une fonctionnalité qui existe est une erreur au même titre qu'en promettre
  une qui n'existe pas. Et celle-ci n'est pas un agrément — le droit à la
  portabilité (RGPD art. 20) s'applique dès le premier utilisateur européen.

  ⚠️ `email_analyses` manquait à l'export : résumés, points clés, brouillons
  rédigés et rendez-vous détectés sont des **données personnelles dérivées**
  des emails de l'utilisateur, et relèvent de la portabilité autant que ses
  tâches. Ajoutées. Le corps des emails, lui, n'y figure pas — il n'est jamais
  stocké.
- **Outlook** : le code est écrit, l'application Azure manque. Voir
  **`OUTLOOK.md`** pour la marche à suivre complète. Résumé : créer
  l'inscription Azure, poser `MICROSOFT_CLIENT_ID` / `MICROSOFT_CLIENT_SECRET`,
  puis basculer `status` à `'live'` dans `lib/providers.ts` — **après** avoir
  connecté une vraie boîte et vu ses emails arriver, jamais avant.

  Tant que `status` vaut `planned`, rien n'est joignable : `/api/mailboxes/connect`
  refuse la demande même appelée à la main, le bouton n'est pas rendu, et la
  vitrine annonce « Bientôt ». C'est la source unique qui tient la porte.

  Les messages Graph sont normalisés dans **exactement** la même forme que les
  messages Gmail (`lib/outlook-fetch.ts`) : tout ce qui vient après — analyse,
  agenda, tâches, temps économisé — ignore d'où vient un email, et doit
  continuer de l'ignorer. Les deux bibliothèques restent séparées plutôt que
  fusionnées derrière une abstraction : les API ne se ressemblent que de loin
  (jetons, pagination, formes de message, étiquettes contre dossiers), et une
  couche commune aurait surtout servi à cacher les endroits où elles divergent.

  ⚠️ **Microsoft fait tourner les jetons de rafraîchissement**, contrairement à
  Google qui réutilise le même indéfiniment. Ne pas réenregistrer celui qui
  revient à chaque rafraîchissement condamne la boîte au premier roulement —
  elle se déconnecterait silencieusement quelques jours plus tard. Voir
  `refreshOutlookToken`.
- ~~**`SITE_URL`**~~ — **le domaine est acheté** : `sveltly.com`, depuis le
  8 novembre 2026. `lib/brand.ts` porte les trois constantes qui en
  dépendent (`SITE_URL`, `BRAND_EMAIL`, `PRIVACY_EMAIL`) et c'est leur
  SEULE déclaration côté Next.

  ⚠️ Neuf fichiers écrivaient `support@sveltly.fr` / `privacy@sveltly.fr`
  en dur alors que `BRAND_EMAIL` existait déjà — pages légales, aide,
  réglages, facturation. Un changement de domaine les aurait laissées fausses
  **en silence** : une adresse morte ne lève aucune erreur, ne casse aucun
  test, et ne se voit qu'au premier message qui n'arrive jamais. Les deux
  adresses sont maintenant importées partout, et `PRIVACY_EMAIL` est séparée
  du support **parce qu'une demande RGPD a un délai légal d'un mois** et ne
  doit pas se noyer dans la file du support.

  `SYSTEM_SENDERS` (`/api/analyze`) **déduit** `digest@` de `SITE_URL` au
  lieu de l'écrire : sinon Sveltly analyserait ses propres emails et
  facturerait une « réponse IA » pour eux. Les anciennes formes `.fr` et
  `.app` restent listées — les garder ne coûte rien, les retirer risquerait
  de facturer un vieux message de test.

  **Une seule copie échappe à la source unique** : `supabase/functions/daily-digest`
  tourne sous Deno, hors du bundle Next, et ne peut donc pas importer
  `lib/brand.ts`. Elle lit la variable d'environnement `SITE_URL`, avec
  `https://sveltly.com` en repli. À changer à la main le jour venu.

  Les URL de redirection OAuth, elles, n'ont RIEN demandé : elles se déduisent
  de `req.nextUrl.origin` et de `window.location.origin`, donc elles suivent
  le domaine qui sert réellement l'application. Il reste à les **déclarer**
  dans la console Google Cloud.
- **Renommage de marque** : `lib/brand.ts` ne gouverne que les pages marketing
  et la navbar. Le reste du projet contient encore « Sveltly » en dur.
- ~~**Délai de réponse et support prioritaire**~~ — **retirés**. Le site
  annonçait « environ quarante-huit heures ouvrées » sur `/contact` et un
  « support prioritaire » dans le forfait Pro. Rien ne tenait ni l'un ni
  l'autre : pas de système de tickets, pas de file d'attente, aucun tri par
  forfait. Les messages arrivent dans une boîte mail.

  Annoncer un délai qu'on ne mesure pas est une promesse — exactement comme
  annoncer une date pour Outlook. `/contact` dit maintenant qu'il n'y a pas
  de délai annoncé, et la ligne « Support » de `/tarifs` dit « Par email »
  des deux côtés, **parce que c'est la même chose**.

  ⚠️ Si un jour un vrai mécanisme existe (file d'attente, étiquette qui trie
  par forfait), la ligne peut revenir. Pas avant.

---

## Vérification

```bash
npx tsc --noEmit -p tsconfig.json   # types
npm run lint                        # ESLint — doit rendre 0
npm test                            # 115 tests, ~0,2 s, aucune dépendance
npm run build                       # build complet (21 pages marketing en statique)
```

### ESLint : ce qui est éteint, et pourquoi

`npm run lint` appelle **ESLint directement**, pas `next lint` — celui-ci
disparaît avec Next 16. Rien n'a été installé : `eslint` et
`eslint-config-next` étaient déjà dans les devDependencies, il ne manquait
que `.eslintrc.json`.

**`react/no-unescaped-entities` est éteinte.** 136 signalements sur 22
fichiers, tous sur l'apostrophe d'un texte FRANÇAIS (« l'email »,
« jusqu'à »). La règle vise l'ambiguïté de l'anglais ; React échappe
correctement, il n'y a aucun risque de rendu. La laisser allumée noyait les
deux seuls vrais défauts sous 136 lignes de bruit — et une sortie que
personne ne lit ne protège de rien.

⚠️ Ce bruit cachait tout de même quelque chose, d'un autre ordre : le site
mélangeait les deux apostrophes, parfois sur la même page. **C'est réglé** —
voir ci-dessous.

### L'apostrophe française est `’` (U+2019), partout dans le texte visible

262 apostrophes droites converties dans 38 fichiers par
`node scripts/apostrophes.js` (`--ecrire` pour appliquer, sans rien pour
simuler). Vérifié sur le HTML servi : plus une seule apostrophe droite dans
le texte visible de `/`, `/tarifs` et `/legal/privacy`.

Le script passe par l'**AST de TypeScript**, jamais par une expression
régulière sur le fichier entier — qui toucherait les imports, les noms de
classes et les chemins. Il ne modifie que `JsxText`, les chaînes et les
morceaux de template, et il **refuse** :

- les spécificateurs de module (`from '…'`) ;
- toute chaîne qui est un opérande de `===` `!==` `==` `!=` ou un `case` —
  y changer un caractère changerait le résultat du test, pas l'affichage ;
- les clés d'objet et les accès indexés ;
- ⚠️ tout ce qui vit sous un `__html`. Cas réel : le script anti-flash du
  thème de `app/layout.tsx` est un template passé à
  `dangerouslySetInnerHTML`. Le codemod voulait convertir les apostrophes de
  ses commentaires JavaScript. Sans effet cette fois — mais on ne laisse pas
  un outil de typographie réécrire du code exécutable. Ce sont les seules
  apostrophes droites qui restent dans le HTML, et elles sont invisibles.

⚠️ **La plage de caractères doit couvrir le latin étendu.** La première
version s'arrêtait à `ÿ` (U+00FF) : les ligatures `œ` et `æ` tombaient
dehors, et **« d'œil » n'était pas converti alors que « qu'un » l'était deux
mots plus loin, dans la même phrase**. Repéré en relisant le diff, pas par
un test. La plage est maintenant `A-Za-zÀ-ÖØ-öø-ÿĀ-ſ`.

Les apostrophes des COMMENTAIRES ne sont jamais touchées, et c'est voulu :
elles ne s'affichent nulle part.

Une seule exception locale dans tout le dépôt : `@next/next/no-img-element`
dans `components/ui/Avatar.tsx`, avec sa raison écrite sur place (image
distante de 34 px, décorative, avec repli sur les initiales).

### Les tests ne coûtent aucune dépendance

`node:test` + `node:assert/strict`, et Node 24 qui exécute le TypeScript
nativement. Ni Vitest, ni Jest, ni ts-node — la règle « ne rien ajouter sans
demander » tient aussi ici.

Huit modules **purs** couverts : `lib/scheduling.ts` (qu'un rendez-vous
Google ou avec invités ne soit JAMAIS déplacé), `lib/ai-usage.ts` (la remise à
zéro mensuelle, jumelle du déclencheur SQL, et la répartition quotidienne du
quota), `lib/tasks.ts` (jeu fermé de catégories, priorité héritée de l'email),
`lib/providers.ts` (aucune phrase réelle ne nomme un fournisseur `planned`),
`lib/dates.ts` (« aujourd'hui » est une date LOCALE), `lib/api-handler.ts`
(un corps d'erreur reste parsable), `lib/lire-json.ts` (une réponse vide ou
HTML ne fait pas lever le client) et `lib/time-saved-calcul.ts` (chaque seconde
annoncée correspond à une action qui a eu lieu). **Cinq** de ces invariants
correspondent à des bugs **déjà survenus**.

⚠️ Un modèle CHIFFRÉ affiché à l'utilisateur doit être testable, donc vivre
hors d'un fichier `.tsx` — le dépouillement de types de Node ne gère pas le
JSX. C'est la raison de `lib/time-saved-calcul.ts`, que `lib/time-saved.tsx`
réexporte : les imports existants n'ont pas changé. Ne pas créer
`lib/time-saved.ts` à côté du `.tsx`, la résolution deviendrait ambiguë.

⚠️ **Les imports relatifs des tests portent l'extension `.ts`** — la résolution
ESM de Node l'exige, d'où `allowImportingTsExtensions` dans `tsconfig.json`.
Et un import de TYPE doit s'écrire `import type` : sinon Node tente de
résoudre `@/types` à l'exécution et échoue. Deux fichiers ont été corrigés
dans ce sens, sans changement de comportement.

Voir `tests/README.md` pour ce qui n'est pas couvert et pourquoi.

**Ne jamais construire pendant que le serveur tourne** : `.next` est corrompu
et le serveur sert l’ancien build en silence. Pire, `npm run start` échoue sur
`EADDRINUSE` sans que rien ne le dise, et on mesure alors la version
précédente en croyant mesurer la nouvelle. L’ordre qui marche : tuer node,
supprimer `.next`, construire, démarrer, **vérifier un HTTP 200 avant de
regarder quoi que ce soit**.

### Éditer du CSS par script : compter les accolades, pas faire confiance à une regex

Un script de nettoyage utilisait
`(?:^/\*[\s\S]*?\*/\n)?^<sélecteur>\s*\{[^}]*\}` avec le drapeau multiligne
pour retirer une règle et son commentaire. Le `[\s\S]*?` pouvait démarrer sur
un commentaire situé des centaines de lignes plus haut : **supprimer une règle
emportait tout le bloc intermédiaire**. Le hero entier a disparu de
`app/page.module.css` sans la moindre erreur de build — les noms de classes
continuaient d’être générés par CSS Modules, seules les règles manquaient, et
ça ne s’est vu qu’à la capture d’écran.

Pour supprimer ou remplacer une règle : repérer le sélecteur en littéral,
compter les accolades jusqu’à la fermeture, ne remonter chercher un
commentaire que sur les lignes **contiguës**, et refuser d’écrire si le
fichier n’est plus équilibré.

### Vérifications utiles

- **Contraste** : un petit script WCAG sur les paires couleur/fond vaut mieux
  qu’un avis. C’est lui qui a montré que le `#A8A29E` de la maquette donnait
  2,41:1 sur le fond de page, très en dessous du minimum AA de 4,5:1.
- **Classes orphelines** : comparer les `styles.X` d’un `.tsx` aux règles de
  son `.module.css` trouve les deux sens — un `className` sans règle (effet
  silencieusement absent) et une règle sans `className` (CSS mort). Attention
  aux faux positifs : `composes` tire des classes côté CSS, et `styles[x]`
  dynamique rend l’analyse statique inopérante.
