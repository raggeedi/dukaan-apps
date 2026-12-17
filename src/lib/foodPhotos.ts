import type { Text } from '../i18n/i18n';
import pasta from '../assets/food/pasta.jpg';
import canjeero from '../assets/food/canjeero.jpg';
import chapati from '../assets/food/chapati.jpg';
import sambusa from '../assets/food/sambusa.jpg';
import chicken from '../assets/food/chicken.jpg';
import fish from '../assets/food/fish.jpg';
import eggs from '../assets/food/eggs.jpg';
import chips from '../assets/food/chips.jpg';
import salad from '../assets/food/salad.jpg';
import mango from '../assets/food/mango.jpg';

// Ready-made food photos for restaurants and food shops. They come from
// Wikimedia Commons; their licences (CC BY / CC BY-SA) ask us to name the
// photographer, which More → Photo credits does. Each is a 160 × 160 JPEG of a
// few KB, cut square from the original.
export type FoodPhoto = { id: string; label: Text; url: string; author: string; license: string; page: string };

export const FOOD_PHOTOS: FoodPhoto[] = [
  { id: 'pasta', label: 'Pasta', url: pasta, author: "ThereMazo", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:After_morning_exercise.jpg" },
  { id: 'canjeero', label: 'Canjeero', url: canjeero, author: "Gilabrand", license: 'CC BY-SA 3.0', page: "https://commons.wikimedia.org/wiki/File:LahohS.jpg" },
  { id: 'chapati', label: 'Chapati', url: chapati, author: "Famartin", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:2020-05-08_19_30_21_Chapati_in_the_Franklin_Farm_section_of_Oak_Hill,_Fairfax_County,_Virginia.jpg" },
  { id: 'sambusa', label: 'Sambusa', url: sambusa, author: "Ravi Dwivedi", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:Dal_Samosa.jpg" },
  { id: 'chicken', label: 'Chicken', url: chicken, author: "Irhanz", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:Ayam_goreng_kalasan,_sleman.jpg" },
  { id: 'fish', label: 'Fish', url: fish, author: "Luisfi", license: 'CC BY-SA 3.0', page: "https://commons.wikimedia.org/wiki/File:081223_fried_fish.JPG" },
  { id: 'eggs', label: 'Eggs', url: eggs, author: "Acabashi", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:Cafe_Max_egg_on_toast_Russell_Street_Stroud_Gloucestershire_England_01.jpg" },
  { id: 'chips', label: 'Chips', url: chips, author: "Sq2id", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:941f50-splendid-table-french-fries.jpg" },
  { id: 'salad', label: 'Salad', url: salad, author: "FitTasteTic", license: 'CC BY-SA 2.0', page: "https://commons.wikimedia.org/wiki/File:10_minute_Recipe_for_a_Healthy_Garden_Salad_-_49859039238.jpg" },
  { id: 'mango', label: 'Mango juice', url: mango, author: "El Mono Espa\u00f1ol", license: 'CC BY-SA 4.0', page: "https://commons.wikimedia.org/wiki/File:Batido_de_mango.jpg" },
];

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
