import type { Text } from '../i18n/i18n';
import bariis from '../assets/food/bariis.jpg';
import bariis_sabiib from '../assets/food/bariis-sabiib.jpg';
import bariis_maraq from '../assets/food/bariis-maraq.jpg';
import baasto from '../assets/food/baasto.jpg';
import spaghetti from '../assets/food/spaghetti.jpg';
import canjeero from '../assets/food/canjeero.jpg';
import malawax from '../assets/food/malawax.jpg';
import doolsho from '../assets/food/doolsho.jpg';
import sambuus from '../assets/food/sambuus.jpg';
import bajiye from '../assets/food/bajiye.jpg';
import baradho from '../assets/food/baradho.jpg';
import digaag from '../assets/food/digaag.jpg';
import hilib_ari from '../assets/food/hilib-ari.jpg';
import hilib_basal from '../assets/food/hilib-basal.jpg';
import suqaar from '../assets/food/suqaar.jpg';
import maraq from '../assets/food/maraq.jpg';
import khudaar from '../assets/food/khudaar.jpg';
import digir from '../assets/food/digir.jpg';
import kalluun from '../assets/food/kalluun.jpg';
import moos from '../assets/food/moos.jpg';
import khudrad from '../assets/food/khudrad.jpg';
import timir from '../assets/food/timir.jpg';
import caano_geel from '../assets/food/caano-geel.jpg';
import shaah from '../assets/food/shaah.jpg';
import cambe from '../assets/food/cambe.jpg';
import avocado from '../assets/food/avocado.jpg';
import karkade from '../assets/food/karkade.jpg';
import sabaayad_maraq from '../assets/food/sabaayad-maraq.jpg';
import sabaayad_digir from '../assets/food/sabaayad-digir.jpg';
import sabaayad_beer from '../assets/food/sabaayad-beer.jpg';
import chapati from '../assets/food/chapati.jpg';
import eggs from '../assets/food/eggs.jpg';
import chips from '../assets/food/chips.jpg';
import salad from '../assets/food/salad.jpg';
import macaroni from '../assets/food/macaroni.jpg';
import cadas from '../assets/food/cadas.jpg';
import misir from '../assets/food/misir.jpg';
import fuul from '../assets/food/fuul.jpg';
import canjeero_mayay from '../assets/food/canjeero-mayay.jpg';
import fadiirad from '../assets/food/fadiirad.jpg';
import beer from '../assets/food/beer.jpg';
import qaxwo from '../assets/food/qaxwo.jpg';
import qare from '../assets/food/qare.jpg';

// Ready-made food photos for restaurants and food shops, each a 240 × 240
// JPEG of a few KB, cut square. Most are Somali dishes Hamza gave for the app
// (no credit needed). Eggs, chips and salad come from Wikimedia Commons; their licences
// (CC BY / CC BY-SA) ask us to name the photographer, which More → Photo
// credits does.
export type FoodPhoto = { id: string; label: Text; url: string; author?: string; license?: string; page?: string };

export const FOOD_PHOTOS: FoodPhoto[] = [
  { id: 'bariis', label: 'Rice', url: bariis },
  { id: 'bariis-sabiib', label: 'Rice with raisins', url: bariis_sabiib },
  { id: 'bariis-maraq', label: 'Rice and stew', url: bariis_maraq },
  { id: 'baasto', label: 'Pasta', url: baasto },
  { id: 'macaroni', label: 'Macaroni', url: macaroni },
  { id: 'spaghetti', label: 'Spaghetti', url: spaghetti },
  { id: 'canjeero', label: 'Canjeero', url: canjeero },
  { id: 'canjeero-mayay', label: 'Canjeero mayay', url: canjeero_mayay },
  { id: 'fadiirad', label: 'Fadiirad', url: fadiirad },
  { id: 'chapati', label: 'Chapati', url: chapati },
  { id: 'sabaayad-maraq', label: 'Chapati and meat stew', url: sabaayad_maraq },
  { id: 'sabaayad-digir', label: 'Chapati and beans', url: sabaayad_digir },
  { id: 'sabaayad-beer', label: 'Chapati and liver', url: sabaayad_beer },
  { id: 'malawax', label: 'Malawax', url: malawax },
  { id: 'doolsho', label: 'Cake', url: doolsho },
  { id: 'sambuus', label: 'Sambusa', url: sambuus },
  { id: 'bajiye', label: 'Bajiye', url: bajiye },
  { id: 'baradho', label: 'Potatoes', url: baradho },
  { id: 'digaag', label: 'Chicken', url: digaag },
  { id: 'hilib-ari', label: 'Goat meat', url: hilib_ari },
  { id: 'hilib-basal', label: 'Meat', url: hilib_basal },
  { id: 'beer', label: 'Liver', url: beer },
  { id: 'suqaar', label: 'Suqaar', url: suqaar },
  { id: 'maraq', label: 'Meat stew', url: maraq },
  { id: 'khudaar', label: 'Vegetable stew', url: khudaar },
  { id: 'digir', label: 'Beans', url: digir },
  { id: 'misir', label: 'Misir', url: misir },
  { id: 'cadas', label: 'Lentils', url: cadas },
  { id: 'fuul', label: 'Fuul', url: fuul },
  { id: 'kalluun', label: 'Fish', url: kalluun },
  { id: 'moos', label: 'Banana', url: moos },
  { id: 'khudrad', label: 'Fruit plate', url: khudrad },
  { id: 'timir', label: 'Dates', url: timir },
  { id: 'caano-geel', label: 'Camel milk', url: caano_geel },
  { id: 'shaah', label: 'Tea', url: shaah },
  { id: 'qaxwo', label: 'Coffee', url: qaxwo },
  { id: 'cambe', label: 'Mango juice', url: cambe },
  { id: 'avocado', label: 'Avocado juice', url: avocado },
  { id: 'karkade', label: 'Hibiscus juice', url: karkade },
  { id: 'qare', label: 'Watermelon juice', url: qare },
  { id: 'eggs', label: 'Eggs', url: eggs, author: "Acabashi", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:Cafe_Max_egg_on_toast_Russell_Street_Stroud_Gloucestershire_England_01.jpg" },
  { id: 'chips', label: 'Chips', url: chips, author: "Sq2id", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:941f50-splendid-table-french-fries.jpg" },
  { id: 'salad', label: 'Salad', url: salad, author: "FitTasteTic", license: 'CC BY-SA 2.0', page: "https://commons.wikimedia.org/wiki/File:10_minute_Recipe_for_a_Healthy_Garden_Salad_-_49859039238.jpg" },
];

// Photos that were replaced by Hamza's newer ones (Dec 2026), by a short
// SHA-256 of the old photo's data URL, as saved with a dish. A dish that
// still shows an old one is moved to the new photo with the same id.
export const REPLACED_PHOTOS: Record<string, string> = {
  '0ff5f40f36c177dc': 'bariis',
  '65c3ba20da8a7bb5': 'hilib-basal',
  a65dfc0ffb6920a2: 'baasto',
  '1849ee933d0dbe00': 'digaag',
  '596afc03c3231ed7': 'chapati',
  d7063c1dfbc9a64d: 'canjeero',
  '964a6a310298f386': 'suqaar',
  b4b5308641b523c0: 'sambuus',
  '22ce364bdfcb1a68': 'avocado',
  '240af15194c30fc9': 'cambe',
  bfed022de5a15b47: 'moos',
  a6e0734cdad68205: 'caano-geel',
  ecd7891eed3a1983: 'hilib-ari',
};

export async function photoHash(dataUrl: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dataUrl));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 16);
}

export const foodPhotoById = (id: string) => FOOD_PHOTOS.find((p) => p.id === id);

// The photo as a data URL, so it is saved with the product like a camera photo.
export async function foodPhotoData(url: string): Promise<string> {
  const blob = await (await fetch(url)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}
