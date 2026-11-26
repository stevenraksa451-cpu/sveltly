// app/api/stripe/portal/route.ts
// Ouvre le portail de facturation Stripe pour l'utilisateur authentifié.
import { NextRequest, NextResponse } from 'next/server'
import { createClient } from '@supabase/supabase-js'
import { routeJson } from '@/lib/api-handler'
import { getStripe, stripeConfigure } from '@/lib/stripe'

// Le portail hébergé par Stripe couvre tout l'après-vente : changer de carte,
// télécharger ses factures, passer du mensuel à l'annuel, résilier. Le
// réécrire ici aurait demandé une demi-douzaine d'écrans et autant d'endroits
// où se tromper — et la résiliation est précisément ce qu'un produit ne doit
// pas rendre difficile.
async function POSTInterne(req: NextRequest) {
  if (!stripeConfigure()) {
    return NextResponse.json(
      { error: 'Le paiement en ligne n’est pas encore configuré.' },
      { status: 503 }
    )
  }

  const accessToken = req.headers.get('authorization')?.replace('Bearer ', '')
  if (!accessToken) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })

  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    { global: { headers: { Authorization: `Bearer ${accessToken}` } } }
  )
  const { data: { user } } = await supabase.auth.getUser()
  if (!user) return NextResponse.json({ error: 'Non autorisé' }, { status: 401 })

  // ⚠️ L'identifiant client est lu DANS LA BASE, à partir de l'utilisateur
  // authentifié — jamais pris dans le corps de la requête. Accepter un
  // `customer` fourni par le client ouvrirait le portail de facturation de
  // n'importe qui : ses factures, son adresse, son moyen de paiement.
  const admin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  )
  const { data: profil } = await admin
    .from('profiles')
    .select('stripe_customer_id')
    .eq('id', user.id)
    .maybeSingle()

  if (!profil?.stripe_customer_id) {
    return NextResponse.json(
      { error: 'Aucun abonnement à gérer pour ce compte.' },
      { status: 404 }
    )
  }

  const session = await getStripe().billingPortal.sessions.create({
    customer: profil.stripe_customer_id,
    return_url: `${req.nextUrl.origin}/settings/billing`,
  })

  return NextResponse.json({ url: session.url })
}

export const POST = routeJson(POSTInterne)
