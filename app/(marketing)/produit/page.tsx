import EditorialPage from '@/components/marketing/templates/EditorialPage'
import HubList from '@/components/marketing/HubList'
import SortingVisual from '@/components/marketing/visuals/SortingVisual'
import { pageMeta } from '@/lib/content/meta'
import { PRODUCT_LINKS } from '@/lib/navigation'
import { SpotMailboxes } from '@/components/marketing/visuals/Spots'
import { PROVIDERS_LIVE_LABEL, PROVIDERS_ANSWER } from '@/lib/providers'

export const metadata = pageMeta({
  title: 'Le produit',
  description: 'Tri, résumé, brouillons de réponse, tâches et agenda. Ce que Sveltly fait de votre boîte Gmail, fonctionnalité par fonctionnalité.',
  path: '/produit',
})

export default function Page() {
  return (
    <EditorialPage
      content={{
        family: 'produit',
        breadcrumb: [{ label: 'Produit', href: '/produit' }],
        title: 'Votre boîte a déjà fait la moitié du travail',
        // ⚠️ La version precedente disait « Sveltly lit vos emails pendant la
        // nuit ». C'est faux : il n'existe aucune tache planifiee, aucun cron
        // et aucune fonction Edge. L'analyse se declenche a l'ouverture de
        // l'application, jamais en arriere-plan. Regle d'honnetete du contenu.
        lede: 'À l’ouverture de Sveltly, vos emails sont classés, les actions qu’ils contiennent en sont extraites et les réponses sont préparées. Il ne vous reste que les décisions.',
        visual: <SortingVisual />,
        headerSpot: <SpotMailboxes size={190} />,
        standfirst: 'Une boîte mail classe par heure d’arrivée. C’est la seule chose qu’elle sait faire, et c’est rarement ce dont vous avez besoin à 8 h 40.',
        blocks: [
          {
            heading: 'Cinq fonctionnalités, et rien de plus',
            body: (
              <>
                <p>
                  Sveltly ne cherche pas à remplacer votre messagerie. Il s’y branche et fait cinq choses :
                  il trie, il résume, il rédige des brouillons, il sort les tâches des paragraphes, et il
                  place les rendez-vous.
                </p>
                <p>
                  Chacune est détaillée sur sa propre page, avec ce qu’elle fait et ce qu’elle ne fait pas.
                </p>
              </>
            ),
            aside: `Boîtes connectables : ${PROVIDERS_ANSWER}`,
          },
          {
            heading: 'Ce qui ne changera pas',
            body: (
              <>
                <p>
                  Aucun email ne part sans votre clic. Aucun message n’est supprimé de Gmail. Aucun événement
                  d’agenda n’est déplacé sans votre accord.
                </p>
                <p>
                  Ce ne sont pas des réglages par défaut qu’on pourrait inverser dans une mise à jour :
                  <strong> ce sont des règles du produit</strong>.
                </p>
              </>
            ),
          },
        ],
        pullQuote: 'Le but n’est pas de lire vos emails plus vite. C’est d’en ouvrir moins.',
        faq: [
          { q: 'Faut-il changer d’adresse ?', a: `Non. Sveltly se connecte à votre boîte ${PROVIDERS_LIVE_LABEL} existante. Vos emails continuent d’arriver et de partir depuis votre adresse habituelle.` },
          { q: 'Combien de temps avant de voir quelque chose ?', a: 'Quelques minutes après la connexion. Les messages récents sont analysés en premier, les plus anciens suivent.' },
          { q: 'Outlook est-il prévu ?', a: 'Oui, c’est décidé et spécifié, mais ce n’est pas encore branché. Aucune date n’est annoncée : nous préférons ne rien promettre avant que ce soit en ligne.' },
        ],
        cta: {
          // Même correction que le lede plus haut : « laissez passer une nuit »
          // sous-entendait un traitement nocturne qui n'existe pas.
          title: 'Connectez une boîte et ouvrez Sveltly demain matin',
          body: 'Vous verrez ce qui remonte et ce qui descend sur vos propres messages. C’est le seul test qui compte.',
        },
      }}
    >
      <HubList title="Fonctionnalité par fonctionnalité" links={PRODUCT_LINKS} />
    </EditorialPage>
  )
}
