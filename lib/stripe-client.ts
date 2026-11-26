// lib/stripe-client.ts — appels Stripe côté NAVIGATEUR.
//
// ⚠️ Ne contient aucune clé. Il n'appelle que nos propres routes, qui
// résolvent l'utilisateur depuis son jeton et lisent l'identifiant client
// EN BASE. Un identifiant Stripe ne transite jamais par le navigateur : le
// laisser circuler permettrait d'ouvrir le portail de facturation d'un tiers.
//
// Ce fichier existe pour que `PlanCards` et l'onglet Réglages → Facturation
// n'aient pas deux copies divergentes de la même logique — c'est exactement
// ainsi que la page Forfait et les Réglages avaient fini par afficher des
// prix différents avant que `PlanCards` ne soit partagé.
import { supabase } from '@/lib/supabase'
import { lireJson } from '@/lib/lire-json'

type Resultat = { erreur: string | null }

/**
 * Ouvre une page Stripe (caisse ou portail) et y redirige le navigateur.
 * Rend un message d'erreur lisible plutôt que de lever : l'appelant affiche,
 * il n'a pas à rattraper.
 */
async function ouvrir(route: string, corps?: Record<string, unknown>): Promise<Resultat> {
  const { data: { session } } = await supabase.auth.getSession()
  if (!session) return { erreur: 'Session expirée. Reconnectez-vous.' }

  const res = await fetch(route, {
    method: 'POST',
    headers: { Authorization: `Bearer ${session.access_token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(corps ?? {}),
  })
  const json = await lireJson<{ url?: string; error?: string }>(res)

  if (json.url) {
    window.location.href = json.url
    return { erreur: null }
  }
  // Tant que les clés ne sont pas posées chez l'hébergeur, les routes rendent
  // 503 avec un message explicite. Mieux vaut le montrer qu'un bouton inerte.
  return { erreur: json.error || 'Le paiement est momentanément indisponible.' }
}

/** Passage en caisse pour un compte Gratuit. */
export function ouvrirCaisse(annuel: boolean): Promise<Resultat> {
  return ouvrir('/api/stripe/checkout', { periodicite: annuel ? 'annuel' : 'mensuel' })
}

/**
 * Portail de facturation : carte, factures, changement de périodicité,
 * résiliation. Tout l'après-vente y vit — on ne réimplémente aucun de ces
 * écrans, et surtout pas la résiliation.
 */
export function ouvrirPortail(): Promise<Resultat> {
  return ouvrir('/api/stripe/portal')
}
