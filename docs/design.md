# Notes de conception

## But
S’entraîner vers un objectif, avec une application sur téléphone.

## Écrans
Aujourd’hui, Planning, Progrès, Sorties, Objectif.

## Choix
- **Plan calculé par des règles dans la page** (choisi) : gratuit, immédiat, explicable.
  Écarté : un plan rédigé par une IA à chaque fois, plus libre mais variable.
- **Aucun serveur** : les données restent sur l’appareil.
- **Backyard** : le nombre de boucles remplace la distance. Sans sorties importées, deux questions
  (plus longue course récente, heures de sport par semaine) fixent le point de départ.
- **Longueur de boucle** : réglée par l’événement (`loop` dans `config.js`, ici 5 km), 6,7 km sinon.
- **Archive Strava** : seul `activities.csv` est lu, pour éviter les doublons et les parcours jamais courus.

## Hors sujet
Synchronisation automatique avec Strava ou Garmin, avis médical.
