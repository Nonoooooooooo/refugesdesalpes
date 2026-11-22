// Corrections transmises directement par les gardiens ou propriétaires d'un refuge, appliquées par-dessus
// la fiche Refuges.info (carte et pages /refuge/ générées au build).
//
// Une correction ne s'applique que tant que la fiche Refuges.info n'a pas été modifiée après sa date :
// dès qu'une version plus récente y est publiée, c'est elle qui s'affiche, et l'entrée peut être retirée d'ici.
//
// Champs remplaçables : description, acces, remarque, proprio, places (qui met aussi à jour l'équipement
// « Capacité d'accueil »). Le texte peut garder le BBCode de Refuges.info ([b], [u], [url=…]…).

const LAC_DU_LOU = {
  remarque: `Période de gardiennage mi-décembre à fin avril et mi-juin à mi-septembre.
Tarif demi-pension : Hiver 89 euros - Eté 69 euros.

Refuge construit et agrandi en 2016.
4 dortoirs : 8 places, 7 places, 6 places et 5 places.

Eau potable et électricité`,
  acces: `[b][u]Accès été :[/u][/b]
A l’arrivée aux Menuires prendre le contournement du village (à droite) en direction de Val Thorens
Départ / arrivée: Plan de l’Eau des Bruyères (sentier 12) ou Chez Pépé Nicolas (sentier 13)
Possibilité de parcours en boucle (uniquement l’été)
Principale étape: le lac !

Accès également possible depuis le parking de Caron à Val Thorens (env. 1h, 100m D+)

[b][u]Accès hiver :[/u][/b]
Raquettes et ski de randonnée au départ du plan de l’eau. Sentier balisé (panneaux bleus « refuge du lac du lou »). Attention ce sentier est un itinéraire hors-piste non sécurisé, les pratiquants l’empruntent à leur risques et périls.
Ski hors-piste : depuis la pointe de la Masse, Boismint ou la Cime Caron.
Les itinéraires hors-piste ne sont pas sécurisés, ils nécessitent connaissances et matériel.
Le refuge n'est pas accessible en voiture ou 4x4.`,
  proprio: `Tél : 07 70 22 86 79
Mail : contact@refugedulacdulou.com
Page facebook : [url=https://www.facebook.com/refugedulaclou/]Le refuge du Lac du Lou.[/url]

Refuge géré par Jonathan et Marie
Site officiel: https://refugedulacdulou.com/`,
}

export const CORRECTIONS = {
  // Refuge du Lac du Lou (Les Menuires) : message des gardiens reçu le 22 novembre 2026
  1122: {
    date: '2026-11-22',
    source: 'le refuge',
    fields: {
      places: 26,
      ...LAC_DU_LOU,
      description: `Capacité d'accueil: 26\n${LAC_DU_LOU.remarque}\n${LAC_DU_LOU.acces}\n${LAC_DU_LOU.proprio}`,
    },
  },
}

/**
 * Fiche corrigée si une correction existe pour ce point et que la fiche Refuges.info n'a pas été modifiée
 * depuis (modif : date de dernière modification Refuges.info, « 2024-07-30 16:36:31+02 »).
 * Ajoute { correction: { date, source } } pour que l'affichage le signale.
 */
export function applyCorrection(id, fiche, modif) {
  const c = CORRECTIONS[id]
  if (!c || !fiche) return fiche
  if (modif && String(modif).slice(0, 10) > c.date) return fiche
  const out = { ...fiche, ...c.fields, correction: { date: c.date, source: c.source } }
  if (c.fields.places != null && Array.isArray(fiche.equipements)) {
    out.equipements = fiche.equipements.map((e) => (/capacit/i.test(e.nom) ? { ...e, valeur: c.fields.places } : e))
  }
  return out
}
