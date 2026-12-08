// Map links for the gallery, built from its address (src/data/gallery.json). "+" for spaces, as the map
// apps write them. Used by "Plan your visit" (home and show pages) and the home page's structured data.
import { ADDRESS, ADDRESS_LINE, GALLERY_INFO } from './site';

const plus = (s: string) => encodeURIComponent(s).replace(/%20/g, '+');
const apple = (s: string) => plus(s).replace(/%2C/g, ',');
const dirQuery = [ADDRESS.streetAddress, ADDRESS.addressLocality, ADDRESS.addressRegion, ADDRESS.postalCode].join(' ');

/** Directions to the gallery. */
export const maps = `https://www.google.com/maps/dir/?api=1&destination=${plus(dirQuery)}`;
export const appleMaps = `https://maps.apple.com/?daddr=${apple(ADDRESS_LINE)}`;
// The address itself opens the exact spot (not directions): Apple Maps on Apple devices, Google Maps elsewhere.
// The pin's coordinates are the gallery's spot on the painted map; update them (and the map) if the gallery moves.
export const GEO = { latitude: 41.50177, longitude: -74.01141 };
export const placeGoogle = `https://www.google.com/maps/search/?api=1&query=${plus(ADDRESS_LINE)}`;
export const placeApple = `https://maps.apple.com/?address=${apple(ADDRESS_LINE)}&ll=${GEO.latitude},${GEO.longitude}&q=${plus(GALLERY_INFO.name)}`;
