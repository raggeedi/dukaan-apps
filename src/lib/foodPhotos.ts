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

// Ready-made food photos for restaurants and food shops, each a 240 × 240
// JPEG of a few KB, cut square. Most are Somali dishes Hamza gave for the app
// (no credit needed). The last four come from Wikimedia Commons; their licences
// (CC BY / CC BY-SA) ask us to name the photographer, which More → Photo
// credits does.
export type FoodPhoto = { id: string; label: Text; url: string; author?: string; license?: string; page?: string };

export const FOOD_PHOTOS: FoodPhoto[] = [
  { id: 'bariis', label: 'Rice and meat', url: bariis },
  { id: 'bariis-sabiib', label: 'Rice with raisins', url: bariis_sabiib },
  { id: 'bariis-maraq', label: 'Rice and stew', url: bariis_maraq },
  { id: 'baasto', label: 'Pasta', url: baasto },
  { id: 'spaghetti', label: 'Spaghetti', url: spaghetti },
  { id: 'canjeero', label: 'Canjeero', url: canjeero },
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
  { id: 'hilib-basal', label: 'Meat with onion', url: hilib_basal },
  { id: 'suqaar', label: 'Suqaar', url: suqaar },
  { id: 'maraq', label: 'Meat stew', url: maraq },
  { id: 'khudaar', label: 'Vegetable stew', url: khudaar },
  { id: 'digir', label: 'Beans', url: digir },
  { id: 'kalluun', label: 'Fish', url: kalluun },
  { id: 'moos', label: 'Banana', url: moos },
  { id: 'khudrad', label: 'Fruit plate', url: khudrad },
  { id: 'timir', label: 'Dates', url: timir },
  { id: 'caano-geel', label: 'Camel milk', url: caano_geel },
  { id: 'shaah', label: 'Tea', url: shaah },
  { id: 'cambe', label: 'Mango juice', url: cambe },
  { id: 'avocado', label: 'Avocado juice', url: avocado },
  { id: 'karkade', label: 'Hibiscus juice', url: karkade },
  { id: 'chapati', label: 'Chapati', url: chapati, author: "Famartin", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:2020-05-08_19_30_21_Chapati_in_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg" },
  { id: 'eggs', label: 'Eggs', url: eggs, author: "Acabashi", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:Cafe_Max_egg_on_toast_Russell_Street_Stroud_Gloucestershire_England_01.jpg" },
  { id: 'chips', label: 'Chips', url: chips, author: "Sq2id", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:941f50-splendid-table-french-fries.jpg" },
  { id: 'salad', label: 'Salad', url: salad, author: "FitTasteTic", license: 'CC BY-SA 2.0', page: "https://commons.wikimedia.org/wiki/File:10_minute_Recipe_for_a_Healthy_Garden_Salad_-_49859039238.jpg" },
];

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
