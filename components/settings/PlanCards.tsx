'use client'
// components/settings/PlanCards.tsx
// Composant partagé entre l'onglet Paramètres > Forfait et /settings/billing,
// pour que prix, fonctionnalités et usage ne divergent plus jamais entre les deux.
import { useEffect, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { useProfile } from '@/hooks/useProfile'
import { PLANS, formatPrice, getPlan } from '@/lib/plans'
import UsageLimitCard from '@/components/ui/UsageLimitCard'
import styles from './PlanCards.module.css'
import { ouvrirCaisse, ouvrirPortail } from '@/lib/stripe-client'

// Premier jour du mois suivant, au format "1er novembre" — la date à
// laquelle le compteur de réponses IA se réinitialise réellement (voir
// resolveMonthlyUsage dans lib/ai-usage.ts, basé sur le mois calendaire).
function nextResetLabel(): string {
  const now = new Date()
  const next = new Date(now.getFullYear(), now.getMonth() + 1, 1)
  const day = next.getDate() === 1 ? '1er' : String(next.getDate())
  return `Réinitialisation le ${day} ${next.toLocaleDateString('fr-FR', { month: 'long' })}`
}

export default function PlanCards() {
  const [annual, setAnnual] = useState(true)
  const [firstName, setFirstName] = useState('')
  // Cache partagé (voir hooks/useProfile.ts) — ce composant est monté à la
  // fois sur l'onglet Paramètres > Forfait et sur /settings/billing ; avant,
  // chacun refaisait sa propre requête profiles au montage.
  const { profile, loading: loadingProfile, refresh } = useProfile()
  const loaded = !loadingProfile

  useEffect(() => {
    async function loadName() {
      const { data: { session } } = await supabase.auth.getSession()
      const name = session?.user?.user_metadata?.full_name || ''
      setFirstName(name.split(' ')[0])
    }
    loadName()
  }, [])

  const currentPlanId = profile?.plan || 'free'
  const aiRepliesUsed = (() => {
    if (!profile) return null
    const resetAt = profile.ai_replies_reset_at ? new Date(profile.ai_replies_reset_at) : new Date()
    const now = new Date()
    const isNewMonth = resetAt.getUTCFullYear() !== now.getUTCFullYear() || resetAt.getUTCMonth() !== now.getUTCMonth()
    return isNewMonth ? 0 : (profile.ai_replies_count ?? 0)
  })()

  const limit = getPlan(currentPlanId).limits.aiRepliesPerMonth
  const limitReached = limit !== null && aiRepliesUsed !== null && aiRepliesUsed >= limit

  const [enCours, setEnCours] = useState(false)
  const [erreur, setErreur] = useState('')
  const [retourPaiement, setRetourPaiement] = useState<'ok' | 'annule' | null>(null)
  const [attenteWebhook, setAttenteWebhook] = useState(false)

  /**
   * Retour depuis la page de paiement Stripe.
   *
   * ⚠️ LA COURSE QUI COMPTE : Stripe renvoie l'utilisateur sur cette page
   * immédiatement après le paiement, mais le forfait n'est écrit que lorsque
   * le WEBHOOK arrive — deux chemins réseau indépendants, et rien ne garantit
   * l'ordre. Sans ce traitement, on vient de payer 12 € et l'écran affiche
   * encore « Gratuit » : le réflexe est alors de repayer, ou d'écrire au
   * support.
   *
   * On relit donc le profil jusqu'à ce que le forfait bascule, pendant une
   * durée bornée. Si le webhook n'est toujours pas arrivé au bout, on le dit
   * franchement plutôt que de tourner indéfiniment — le paiement, lui, est
   * bien passé, et le forfait s'appliquera de toute façon.
   */
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const etat = params.get('paiement')
    if (etat !== 'ok' && etat !== 'annule') return

    setRetourPaiement(etat)
    // Nettoie l'URL : un rechargement ne doit pas rejouer le message, et la
    // barre d'adresse n'a pas à garder une trace du passage en caisse.
    window.history.replaceState({}, '', window.location.pathname)
    if (etat !== 'ok') return

    let annule = false
    setAttenteWebhook(true)
    ;(async () => {
      // ~15 s au total : largement au-delà du délai habituel d'un webhook
      // Stripe, et assez court pour ne pas donner l'impression d'un blocage.
      for (let i = 0; i < 10; i++) {
        await new Promise(r => setTimeout(r, 1500))
        if (annule) return
        const frais = await refresh()
        if (frais?.plan === 'pro') break
      }
      if (!annule) setAttenteWebhook(false)
    })()
    return () => { annule = true }
  }, [refresh])

  /**
   * Un abonné Pro passe par le PORTAIL Stripe pour tout : changer de carte,
   * récupérer ses factures, passer au mensuel, résilier. On ne réimplémente
   * aucun de ces écrans — et surtout pas la résiliation, que le site promet
   * aussi simple que l'inscription (/securite/controle-de-vos-donnees).
   *
   * Un compte Gratuit part en caisse. La périodicité suit l'interrupteur
   * mensuel/annuel affiché juste au-dessus : cliquer « Passer à ce forfait »
   * en voyant 9,60 € doit facturer l'annuel, pas le mensuel.
   */
  async function handlePlanClick() {
    setErreur('')
    setEnCours(true)
    try {
      // Un abonné Pro va au PORTAIL (carte, factures, périodicité,
      // résiliation). Un compte Gratuit part en caisse, avec la périodicité
      // de l'interrupteur affiché juste au-dessus : cliquer en voyant 9,60 €
      // doit facturer l'annuel, pas le mensuel.
      const { erreur: e } = currentPlanId === 'pro'
        ? await ouvrirPortail()
        : await ouvrirCaisse(annual)
      if (e) setErreur(e)
    } finally {
      setEnCours(false)
    }
  }

  return (
    <div>
      {retourPaiement === 'ok' && (
        <div className={styles.usage} role="status">
          <div className={styles.usageHead}>
            <span className={styles.usageLabel}>
              {attenteWebhook
                ? 'Paiement accepté — activation de votre forfait en cours…'
                : currentPlanId === 'pro'
                  ? 'Merci, votre forfait Pro est actif.'
                  : 'Paiement accepté. L’activation prend parfois une minute : rechargez la page si le forfait n’apparaît pas encore.'}
            </span>
          </div>
        </div>
      )}
      {retourPaiement === 'annule' && (
        <div className={styles.usage} role="status">
          <div className={styles.usageHead}>
            <span className={styles.usageLabel}>
              Paiement abandonné — rien n’a été débité, votre forfait n’a pas changé.
            </span>
          </div>
        </div>
      )}

      {loaded && limit !== null && aiRepliesUsed !== null && (
        limitReached ? (
          <div className={styles.usageLimitWrap}>
            <UsageLimitCard
              title="Limite de réponses IA atteinte"
              message={`${firstName ? firstName + ', vous avez' : 'Vous avez'} utilisé vos ${limit} réponses IA du mois. Elles se réinitialisent automatiquement — ou passez à Pro pour un usage illimité dès maintenant.`}
              current={aiRepliesUsed}
              max={limit}
              resetLabel={nextResetLabel()}
            />
          </div>
        ) : (
          <div className={styles.usage}>
            <div className={styles.usageHead}>
              <span className={styles.usageLabel}>Réponses IA utilisées ce mois-ci</span>
              <span className={styles.usageCount}>{aiRepliesUsed} / {limit}</span>
            </div>
            <div className={styles.usageTrack}>
              <div
                className={styles.usageFill}
                style={{ width: `${Math.min(100, (aiRepliesUsed / limit) * 100)}%` }}
              />
            </div>
          </div>
        )
      )}

      <div className={styles.toggleRow}>
        <span className={!annual ? styles.toggleLabelActive : styles.toggleLabel}>Mensuel</span>
        <button
          className={`${styles.toggle} ${annual ? styles.toggleOn : ''}`}
          onClick={() => setAnnual(!annual)}
          aria-label="Basculer entre facturation mensuelle et annuelle"
        >
          <span className={styles.toggleThumb} />
        </button>
        <span className={annual ? styles.toggleLabelActive : styles.toggleLabel}>
          Annuel
          <span className={styles.savingsBadge}>-20%</span>
        </span>
      </div>

      <div className={styles.grid}>
        {PLANS.map(plan => {
          const isCurrent = plan.id === currentPlanId
          const { price, period } = formatPrice(plan, annual)

          return (
            <div
              key={plan.id}
              className={`${styles.card} ${isCurrent ? styles.cardCurrent : ''} ${plan.id === 'pro' ? styles.cardFeatured : ''}`}
            >
              {plan.id === 'pro' && !isCurrent && <span className={styles.badge}>Recommandé</span>}
              {isCurrent && <span className={`${styles.badge} ${styles.badgeCurrent}`}>Forfait actuel</span>}

              <h3 className={styles.name}>{plan.name}</h3>
              <p className={styles.tagline}>{plan.tagline}</p>
              <p className={styles.price}>{price}<span className={styles.period}>{period}</span></p>

              {/* Un abonné Pro doit pouvoir atteindre son portail : c'est là
                  que vivent ses factures et la résiliation. Le bouton de sa
                  carte actuelle ne peut donc plus être simplement désactivé. */}
              <button
                className={styles.btn}
                disabled={enCours || (isCurrent && currentPlanId !== 'pro')}
                onClick={handlePlanClick}
              >
                {enCours
                  ? 'Un instant…'
                  : currentPlanId === 'pro'
                    ? (isCurrent ? 'Gérer mon abonnement' : 'Résilier le Pro')
                    : (isCurrent ? 'Plan actif' : 'Passer à ce forfait')}
              </button>

              <ul className={styles.features}>
                {plan.features.map(f => (
                  <li key={f} className={styles.featureItem}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5"><polyline points="20 6 9 17 4 12"/></svg>
                    {f}
                  </li>
                ))}
              </ul>
            </div>
          )
        })}
      </div>

      {erreur && <p className={styles.footnote} role="alert" style={{ color: 'var(--urgent)' }}>{erreur}</p>}

      <p className={styles.footnote}>
        Vous pouvez changer de forfait ou annuler à tout moment. Aucune carte requise pour rester sur le plan gratuit.
      </p>
    </div>
  )
}
