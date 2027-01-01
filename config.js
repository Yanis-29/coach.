// Réglages de cette version.
// Supprimez COACH_EVENT pour une appli sans objectif commun.
window.COACH_LOCAL = true; // les données restent sur l'appareil
window.COACH_EVENT = {
  name: 'Backyard', sport: 'backyard', date: '2027-02-27',
  loop: 5, // km par boucle, un départ toutes les heures
  label: 'Samedi 27 février 2027 à 16 h',
  start: '2027-02-27T16:00:00+01:00', // départ du compte à rebours
  end: '2027-03-01T00:00:00+01:00',
  formerDate: '2027-02-26', // les objectifs enregistrés à cette date sont repris
};
