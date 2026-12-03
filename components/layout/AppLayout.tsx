'use client'
// components/layout/AppLayout.tsx
import Header from './Header'
import styles from './AppLayout.module.css'

interface AppLayoutProps {
  children: React.ReactNode
  title: string
  subtitle?: React.ReactNode
  // ⚠️ Il y avait ici un `hideTitle` qui rendait le <h1> du Header en
  // `sr-only`. Le tableau de bord était son SEUL utilisateur, parce qu'il
  // affichait déjà « Bonjour, Steven » — mais le résultat était une barre du
  // haut sans nom de page sur la seule page où l'on arrive en se connectant.
  // Il porte désormais son titre comme les sept autres, et le salut est passé
  // en h2. Plus personne ne passait la prop : la garder aurait laissé un
  // commentaire qui nomme un utilisateur disparu.
  //
  // Le titre d'ONGLET ne passe pas par ici : il se règle par un export
  // `metadata` dans un layout.tsx de segment (voir
  // app/(app)/dashboard/layout.tsx). Un `document.title` impératif se fait
  // écraser par la gestion interne du <title> du App Router.
}

export default function AppLayout({ children, title, subtitle }: AppLayoutProps) {
  return (
    <>
      <Header title={title} subtitle={subtitle} />
      <main className={styles.content}>
        {children}
      </main>
    </>
  )
}
