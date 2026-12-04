# ADR-0005 : Personnes morales sans SIRET

## Statut

Accepté le 4 novembre 2026, révisé le 4 décembre 2026. Cette décision complète l’ADR-0002.

## Contexte

Des dossiers Onagre désignent une personne morale sans permettre de retrouver son SIRET. L’absence de SIRET ne signifie pas l’absence de nom exploitable. Un SIRET fictif rendrait l’identité trompeuse.

## Décision

Pour une personne morale déclarée dans Onagre, l’import cherche son SIRET. S’il est connu ou retrouvé de façon fiable, le porteur est une `entreprise`. Sinon, le porteur référence une ligne de la table `personne_morale_sans_siret`.

Le porteur peut donc référencer une personne physique, une entreprise identifiée par son SIRET, ou une personne morale sans SIRET. Une contrainte impose exactement une de ces références.

Une personne morale sans SIRET possède un nom obligatoire, une adresse facultative et un SIREN facultatif à 9 chiffres. Elle ne conserve ni provenance ni statut de vérification. Aucun SIRET fictif n’est créé.

Chaque ligne appartient à une seule demande. Ni le nom, ni le SIREN ne déclenchent de fusion automatique. Un SIRET identifié plus tard remplace le porteur par le chemin SIRET existant, sans modifier les contacts.

Dans l’administration, un formulaire dédié permet de renseigner un porteur absent, de compléter une personne morale sans SIRET issue d’Onagre ou de la remplacer par un SIRET. Cette opération requiert le droit de modification des dossiers, est journalisée et ne modifie que le porteur.

L’interface présente ce porteur comme une « Personne morale », avec son nom, son SIREN et son adresse. Les listes, la recherche et les exports utilisent son nom et, s’il existe, son SIREN. Les documents et statistiques qui ne prennent en charge que le SIRET ne reçoivent pas de faux SIRET.

## Conséquences

L’import conserve le nom d’une personne morale non identifiée sans lui attribuer un établissement. Les dossiers avec un SIRET et ceux avec une personne morale sans SIRET restent distincts dans les comptes. Les fichiers Onagre préparés gardent leur format `organisation` ; l’import n’en retient que le nom, l’adresse et le SIREN.
