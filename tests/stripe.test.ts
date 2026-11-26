// Traduction statut Stripe → forfait Sveltly — lib/stripe.ts
//
// Ces tests gardent une DÉCISION PRODUIT qui ressemble à un bug et risque
// donc d'être « corrigée » un jour par mégarde : `past_due` donne toujours
// droit au Pro.
//
// `past_due` signifie qu'un paiement a échoué et que Stripe va réessayer
// pendant plusieurs jours — le cas courant est une carte qui vient d'expirer.
// Couper l'accès au premier échec punirait quelqu'un qui a payé onze mois
// d'affilée, et le ferait sans prévenir. L'accès ne s'arrête que lorsque
// Stripe abandonne, c'est-à-dire en `unpaid` ou `canceled`.
//
// Quelqu'un qui relit `STATUTS_PRO` sans ce contexte verra une anomalie.
// D'où ce test, qui échouera plutôt que de laisser la correction passer en
// silence.
import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { planDepuisStatut } from '../lib/stripe.ts'

describe('planDepuisStatut', () => {
  test('un abonnement actif donne le Pro', () => {
    assert.equal(planDepuisStatut('active'), 'pro')
  })

  test('⚠️ past_due GARDE le Pro — décision assumée, pas un oubli', () => {
    assert.equal(
      planDepuisStatut('past_due'),
      'pro',
      'Stripe réessaie pendant plusieurs jours : couper au premier échec reviendrait à sanctionner une carte expirée.'
    )
  })

  test('une période d’essai donne le Pro', () => {
    assert.equal(planDepuisStatut('trialing'), 'pro')
  })

  test('les statuts terminaux retombent sur le gratuit', () => {
    for (const statut of ['canceled', 'unpaid', 'incomplete', 'incomplete_expired', 'paused']) {
      assert.equal(planDepuisStatut(statut), 'free', `${statut} ne doit pas donner le Pro`)
    }
  })

  test('absence de statut = gratuit, jamais Pro', () => {
    // Le défaut doit toujours pencher vers le MOINS de droits : un statut
    // inconnu ou absent ne doit pas ouvrir le Pro par accident.
    assert.equal(planDepuisStatut(null), 'free')
    assert.equal(planDepuisStatut(undefined), 'free')
    assert.equal(planDepuisStatut(''), 'free')
    assert.equal(planDepuisStatut('statut_invente_par_stripe_en_2030'), 'free')
  })
})
