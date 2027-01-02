# Coach vélo, trail et backyard

[![tests](https://github.com/Yanis-29/coach./actions/workflows/tests.yml/badge.svg)](https://github.com/Yanis-29/coach./actions/workflows/tests.yml)

Une application de coaching pensée pour le téléphone : on choisit un objectif, on suit un plan d’entraînement jour par jour. Sans compte et sans serveur, les données restent sur l’appareil.

La version de ce dépôt propose un événement commun, une **backyard** le samedi 27 février 2027 à 16 h, avec un compte à rebours. Après le départ, il affiche la boucle en cours et le temps avant la suivante.

| Accueil | Aujourd’hui | Planning | Sorties |
|:-:|:-:|:-:|:-:|
| <img src="docs/captures/accueil.png" width="200" alt="Écran d’accueil"> | <img src="docs/captures/aujourdhui.png" width="200" alt="Séance du jour"> | <img src="docs/captures/planning.png" width="200" alt="Planning de la semaine"> | <img src="docs/captures/sorties.png" width="200" alt="Import des sorties"> |

*Captures réalisées avec des données inventées.*

## Fonctionnalités

- **Compte à rebours** de l’événement, puis compteur de boucles.
- Objectif **backyard**, **trail** ou **vélo**, avec les jours d’entraînement de son choix (3 à 6).
- Plan adapté au niveau : à partir des sorties importées, ou de deux questions si on n’en a aucune.
- Séances du jour et du lendemain ; on peut les noter faites ou pas faites, les déplacer ou les annuler.
- Import **Strava** et **Garmin** (ZIP, CSV, GPX, FIT), ou ajout d’une sortie à la main.
- Graphiques d’heures, de dénivelé et de charge ; VO2max ; effort ressenti.
- Thème clair et sombre.

## Lancer l’application

```bash
git clone https://github.com/Yanis-29/coach.
cd coach.
npm start          # puis ouvrir http://localhost:8000
```

Il n’y a rien à compiler. Ouvrir `index.html` à travers un serveur suffit. Avec Node.js 22.19 ou plus : `npm ci && npm run dev` lance la même chose dans le runtime Cloudflare.

## Déploiement

### Cloudflare Workers (principal)

L’application est servie par [Workers avec Static Assets](https://developers.cloudflare.com/workers/static-assets/), sans code serveur.

1. Dans le tableau de bord Cloudflare : **Workers & Pages → Create application → GitHub**.
2. Choisir ce dépôt. Le nom du Worker doit être `coach`, comme dans [`wrangler.jsonc`](wrangler.jsonc).
3. Garder la commande de déploiement `npx wrangler deploy`, puis **Save and Deploy**.

Ensuite, chaque push sur `main` met le site à jour. Les requêtes vers les fichiers statiques sont gratuites et illimitées.

### Autres hébergeurs (secours)

- **Netlify** : [`netlify.toml`](netlify.toml) règle le build. Sur l’offre gratuite, chaque déploiement de production consomme des crédits.
- **GitHub Pages** : **Settings → Pages → Deploy from a branch → `main` / `(root)`**.

## Configuration

Aucune variable d’environnement ni aucun secret. Les réglages de l’événement sont dans `config.js`.

## Importer ses sorties

| Source | Comment exporter | Fichier à importer |
|---|---|---|
| Strava | Sur le site : Paramètres → Mon compte → « Télécharger votre compte » | Le ZIP reçu par e-mail, tel quel |
| Strava, une activité | Page de l’activité → Exporter GPX | Le fichier GPX |
| Garmin | [Gestion des données Garmin](https://www.garmin.com/en-US/account/datamanagement/) | Le ZIP reçu par e-mail |

Il n’y a pas de synchronisation automatique.

## Le plan backyard

Une backyard, c’est une boucle à couvrir à chaque heure pile : 6,7 km dans le format classique, **5 km pour l’événement de cette version**. Le plan contient :

- des sorties longues en course-marche, qui montent progressivement ;
- des séances à l’allure de la course (40 à 45 min par boucle de 5 km, marche comprise) ;
- des **mini-backyards**, pour répéter la routine de pause et de ravitaillement ;
- de la marche active et du renforcement ;
- une semaine allégée de temps en temps et un affûtage avant le jour J.

Les repères (volume, délais de préparation, ravitaillement) s’inspirent de l’article de [Campus Coach sur la préparation d’une backyard](https://campus.coach/blog/preparer-une-backyard). Le calcul exact est propre à ce projet, dans [`logic.js`](logic.js).

## Personnaliser

[`config.js`](config.js) définit l’événement (nom, date, longueur de la boucle, heure de départ et de fin). Supprimez `COACH_EVENT` pour obtenir une application sans événement.

## Structure

```
index.html        page et styles
app.js            écrans et sauvegarde
logic.js          calculs : plan, charge, lecture des fichiers
config.js         réglages de cette version
wrangler.jsonc    configuration Cloudflare
scripts/          copie les fichiers publiés dans dist/
manifest.webmanifest, icon-*.png   installation sur l’écran d’accueil
tests/            tests des calculs
docs/             notes de conception et captures
```

## Tests

```bash
npm ci
npm test         # calculs du plan et lecture des fichiers
npm run check    # vérifie la configuration Cloudflare sans publier
```

Les tests n’utilisent que des données fabriquées.

## Sécurité et confidentialité

- Les sorties et les réglages restent dans le navigateur (ou dans le stockage local du conteneur d’exécution quand il est fourni). L’application n’envoie pas les fichiers d’activité vers une API de coaching.
- Aucune limite de taille n’est imposée aux fichiers ni aux archives d’activité pour ne pas bloquer les exports Garmin/Strava. Des garde-fous structurels conservent une limite de 5 000 entrées et 4 niveaux d’archives imbriquées. Les très grosses archives peuvent toutefois demander davantage de mémoire au navigateur.
- Les fichiers `.fit`, `.gpx`, `.csv`, `.zip` et les sauvegardes personnelles sont ignorés par Git grâce au `.gitignore`.
- Le fichier `_headers` ajoute des en-têtes HTTP de protection sur les déploiements Netlify compatibles.
- L’application n’a pas de compte ni d’authentification : les données du navigateur sont accessibles à toute personne utilisant ce même profil Windows/navigateur.

## Vie privée

Les sorties et les réglages sont enregistrés dans le navigateur, sur l’appareil. La page télécharge seulement ses polices (Google Fonts) et la bibliothèque [JSZip](https://stuk.github.io/jszip/) (cdnjs).

## Limites

- Le plan est calculé par des règles simples. Ce n’est pas un avis médical : en cas de douleur ou de doute, arrêtez et voyez un médecin.
- L’import Strava a été testé avec des fichiers fabriqués, pas encore avec un export réel.
- L’application est en français uniquement.
