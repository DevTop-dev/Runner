// Ajánlott kolozsvári futóhelyek. A koordináták a helyek közelítő középpontjai –
// műholdas térképen ellenőrizd, és bátran bővítsd a listát (a neveket az i18n.js-be vedd fel).
import { t } from './lang.js';

export const PLACES = [
  { id: 'central', lat: 46.76917, lng: 23.5775 },
  { id: 'iulius', lat: 46.7732, lng: 23.6305 },
  { id: 'sports', lat: 46.7664, lng: 23.5655 },
  { id: 'terenuri', lat: 46.7548, lng: 23.5562 },
  { id: 'fortress', lat: 46.7745, lng: 23.5808 },
  { id: 'hoia', lat: 46.7766, lng: 23.5480 },
  { id: 'lakes', lat: 46.7758, lng: 23.6395 },
];
export const placeName = (p) => t(`place.${p.id}`);
export const placeInfo = (p) => t(`place.${p.id}.info`);
