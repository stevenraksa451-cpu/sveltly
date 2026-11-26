// lib/stripe.ts — source unique de la configuration Stripe côté serveur.
//
// ⚠️ Ce fichier ne doit JAMAIS être importé par un composant client. Il lit
// `STRIPE_SECRET_KEY`, et une clé secrète qui part dans le bundle navigateur
// est une clé compromise : elle donne accès aux clients, aux abonnements et
// aux remboursements de tout le compte. Les routes de `app/api/stripe/*` sont
// les seuls appelants légitimes.
import Stripe from 'stripe'

let client: Stripe | null = null

/**
 * Le client Stripe, construit À LA DEMANDE.
 *
 * ⚠️ Surtout pas `new Stripe(...)` au chargement du module : le SDK lève
 * « Neither apiKey nor config.authenticator provided » quand la clé est
 * absente, et il le fait À L'IMPORT. Tout fichier important ce module
 * planterait alors avant d'exécuter la moindre ligne — y compris un test qui
 * ne veut que la fonction pure plus bas, et y compris une route déployée
 * avant que les clés ne soient posées chez l'hébergeur. L'erreur tomberait
 * au chargement, loin du paiement, et serait illisible.
 *
 * Construit paresseusement, le module s'importe partout sans risque, et
 * `stripeConfigure()` reste le seul endroit qui décide si le paiement est
 * disponible.
 */
export function getStripe(): Stripe {
  if (!client) {
    client = new Stripe(process.env.STRIPE_SECRET_KEY ?? '', {
      // Version d'API épinglée. Sans épinglage, Stripe sert la version
      // associée au compte, qui peut changer depuis leur tableau de bord — et
      // la forme des objets reçus par le webhook changerait alors sans qu'une
      // seule ligne de ce dépôt ait bougé.
      //
      // Doit correspondre à la version pour laquelle les types du SDK
      // installé ont été générés, sinon TypeScript refuse la configuration.
      apiVersion: '2026-11-18.endive',
      // Permet à Stripe d'identifier l'origine des appels dans ses journaux.
      appInfo: { name: 'Sveltly', url: 'https://sveltly.com' },
    })
  }
  return client
}

/**
 * Les deux tarifs du forfait Pro, lus dans l'environnement.
 *
 * Ils ne sont PAS écrits en dur : un identifiant de tarif diffère entre le
 * mode test et le mode production, et coder celui de test rendrait le
 * paiement inopérant en production sans la moindre erreur au build.
 */
export const PRIX = {
  mensuel: process.env.STRIPE_PRICE_PRO_MONTHLY ?? '',
  annuel: process.env.STRIPE_PRICE_PRO_ANNUAL ?? '',
} as const

export type Periodicite = keyof typeof PRIX

/**
 * Vrai si la configuration Stripe est complète.
 *
 * Sert à ce que l'application dise « le paiement n'est pas branché » plutôt
 * que de renvoyer une erreur 500 incompréhensible quand une variable manque —
 * ce qui est exactement l'état du déploiement tant que les clés ne sont pas
 * posées chez l'hébergeur.
 */
export function stripeConfigure(): boolean {
  return Boolean(process.env.STRIPE_SECRET_KEY && PRIX.mensuel && PRIX.annuel)
}

/**
 * Statuts d'abonnement Stripe qui donnent droit au forfait Pro.
 *
 * ⚠️ `past_due` EN FAIT PARTIE, et c'est une décision, pas un oubli.
 *
 * `past_due` signifie qu'un paiement a échoué et que Stripe va réessayer
 * pendant plusieurs jours — le cas le plus courant est une carte qui vient
 * d'expirer. Couper l'accès au premier échec punirait quelqu'un qui a payé
 * onze mois d'affilée pour une carte à renouveler, et le ferait au pire
 * moment : sans prévenir, en pleine journée de travail. Stripe relance par
 * email de son côté ; si les tentatives échouent toutes, l'abonnement passe
 * à `unpaid` ou `canceled`, et C'EST LÀ que l'accès s'arrête.
 *
 * `trialing` y figure aussi pour que la mécanique fonctionne si une période
 * d'essai est ajoutée un jour. Aucune n'est configurée aujourd'hui.
 */
const STATUTS_PRO = new Set(['active', 'trialing', 'past_due'])

/** Traduit un statut d'abonnement Stripe en identifiant de forfait Sveltly. */
export function planDepuisStatut(statut: string | null | undefined): 'free' | 'pro' {
  return statut && STATUTS_PRO.has(statut) ? 'pro' : 'free'
}
