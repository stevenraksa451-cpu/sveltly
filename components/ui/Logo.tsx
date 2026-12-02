'use client'
// components/ui/Logo.tsx
import Image from 'next/image'
// Import STATIQUE : Next lit largeur, hauteur et empreinte du fichier à la
// compilation. C'est ce qui rend impossible la désynchronisation entre les
// proportions déclarées et celles du fichier réel.
import logoSrc from '../../public/logo.png'
import styles from './Logo.module.css'

interface LogoProps {
  size?: number
  animated?: boolean
  showText?: boolean
  textColor?: string
  /**
   * À activer pour le logo de la barre de navigation, visible sans défiler.
   * Sans ça, next/image le charge en différé, ce qui retarde le premier
   * élément identifiable de la page.
   */
  priority?: boolean
}

export default function Logo({ size = 32, animated = false, showText = true, textColor, priority = false }: LogoProps) {
  // ⚠️ AUCUN ratio n'est écrit ici, et c'est délibéré.
  //
  // La version précédente déclarait `width={size * 1.5}` sur la foi d'un
  // commentaire disant « le logo n'est pas carré (ratio ~3:2) ». C'était vrai
  // du fichier de l'époque (1536×1024). Le jour où `public/logo.png` a été
  // recadré, la déclaration est restée, et le composant annonçait à
  // next/image des proportions que le fichier n'avait plus. Et il a été
  // recadré PLUSIEURS FOIS depuis — raison pour laquelle aucune dimension
  // n'est citée ici : la phrase vieillirait comme la déclaration qu'elle
  // raconte. Rien n'a cassé visiblement (le `width: auto` du style
  // l'emportait), mais next/image choisissait sa source sur une largeur
  // fausse, et la boîte réservée avant chargement ne correspondait plus.
  //
  // L'import STATIQUE supprime la question : Next lit les dimensions réelles
  // du fichier à la compilation. Recadrer le logo à nouveau ne pourra plus
  // désynchroniser quoi que ce soit — il n'y a plus de chiffre à tenir à jour.
  return (
    <div className={styles.logo}>
      {/* next/image, et non <img> : le fichier source fait 1536x1024 pour
          1 Mo, alors qu'il s'affiche à 32 px de haut. En balise brute, ce
          mégaoctet partait tel quel à chaque visiteur — Lighthouse mesurait
          2,58 Mo de poids total sur la page d'accueil. next/image le
          redimensionne et le sert en WebP/AVIF selon le navigateur. */}
      <Image
        src={logoSrc}
        // alt vide quand le nom est déjà écrit en toutes lettres à côté :
        // un lecteur d'écran annonçait « Sveltly Sveltly ». L'image devient
        // décorative, le texte porte le nom. Sans texte, l'image EST le nom.
        alt={showText ? '' : 'Sveltly'}
        // ⚠️ `sizes` est OBLIGATOIRE ici, et c'est la contrepartie de l'import
        // statique. Sans largeur déclarée, next/image ne sait pas à quelle
        // taille le logo sera affiché : le navigateur a alors choisi la source
        // la plus grande du srcset — le fichier ENTIER (811×819) pour un logo
        // de 32 px. Mesuré. C'est précisément le défaut du mégaoctet servi
        // pour 32 px que CLAUDE.md documente, réintroduit par la porte de
        // derrière.
        //
        // On déclare donc la taille d'AFFICHAGE, que le composant connaît, au
        // lieu du ratio, qu'il ne doit pas supposer. ×2 pour les écrans à
        // haute densité.
        sizes={`${size * 2}px`}
        priority={priority}
        style={{ height: size, width: 'auto', display: 'block' }}
        className={animated ? styles.animated : ''}
      />
      {showText && (
        // Texte plein (pas de dégradé — voir la note dans Logo.module.css),
        // sauf le "e" : seule lettre en couleur de marque, le caractère
        // distinctif du logotype. textColor (si fourni) l'emporte sur les
        // deux pour les contextes à fond déjà coloré (ex: bouton indigo).
        <span className={styles.text} style={textColor ? { color: textColor } : undefined}>
          Sv<span className={styles.e} style={textColor ? { color: textColor } : undefined}>e</span>ltly
        </span>
      )}
    </div>
  )
}
