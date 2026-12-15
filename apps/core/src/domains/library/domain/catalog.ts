// The books the Library screen offers for download (formerly zims.txt in
// the old knowledge container). Nothing is downloaded until the user selects it;
// any other Kiwix name can be added on the screen too.
//
// key: the ZIM file name WITHOUT the date suffix and ".zim", exactly as on
// https://download.kiwix.org/zim/ (wikipedia_en_medicine_maxi_2026-10.zim ->
// wikipedia_en_medicine_maxi). Many topics come in flavours: _maxi (with
// images), _nopic, _mini (intro only).
// size: approximate, in bytes (Kiwix catalog of 2026-12).

export interface CatalogItem {
  key: string;
  title: string;
  description: string;
  size: number;
  /** ISO 639-3 */
  language: string;
}

export interface CatalogGroup {
  id: string;
  label: string;
  items: CatalogItem[];
}

const MB = 1024 ** 2;
const GB = 1024 ** 3;

export const CATALOG: CatalogGroup[] = [
  {
    id: 'medical',
    label: 'Medical / First aid',
    items: [
      { key: 'wikipedia_en_medicine_maxi', title: 'WikiMed', description: "Wikipedia's medical articles, with images.", size: 1.74 * GB, language: 'eng' },
      { key: 'irp.fas.org_en_military-medicine', title: 'Military medicine', description: 'Field medicine manuals (FAS).', size: 60 * MB, language: 'eng' },
      { key: 'nhs.uk_en_medicines', title: 'NHS Medicines A-Z', description: 'What common medicines are for and how to take them.', size: 15 * MB, language: 'eng' },
      { key: 'medlineplus.gov_en_all', title: 'MedlinePlus', description: 'Health topics, drugs and a medical encyclopedia (NIH).', size: 1.81 * GB, language: 'eng' },
      { key: 'wwwnc.cdc.gov_en_all', title: "CDC Travelers' Health", description: 'Diseases, vaccines and health risks by destination.', size: 170 * MB, language: 'eng' },
      { key: 'mdwiki_en_all_maxi', title: 'MDWiki', description: 'Medical encyclopedia curated by WikiProjectMed, with images.', size: 2.14 * GB, language: 'eng' },
      { key: 'libretexts.org_en_med', title: 'Medicine LibreTexts', description: 'Open textbooks: anatomy, nursing, pharmacology.', size: 1.11 * GB, language: 'eng' },
      { key: 'medicalsciences.stackexchange.com_en_all', title: 'Medical Sciences Q&A', description: 'Questions and answers on medicine and health (Stack Exchange).', size: 60 * MB, language: 'eng' },
      { key: 'medcoe.army.mil_en_borden', title: 'Borden Institute', description: 'Textbooks of military and emergency medicine (US Army).', size: 5.7 * GB, language: 'eng' },
      { key: 'gutenberg_en_lcc-r', title: 'Gutenberg: Medicine', description: 'Public domain books on medicine and nursing (Project Gutenberg, class R).', size: 1.43 * GB, language: 'eng' },
      { key: 'wikipedia_de_medicine_maxi', title: 'WikiMed (Deutsch)', description: "German Wikipedia's medical articles, with images.", size: 390 * MB, language: 'deu' },
      { key: 'wikipedia_fr_medicine_maxi', title: 'WikiMed (Français)', description: "French Wikipedia's medical articles, with images.", size: 800 * MB, language: 'fra' },
      { key: 'wikipedia_it_medicine_maxi', title: 'WikiMed (Italiano)', description: "Italian Wikipedia's medical articles, with images.", size: 250 * MB, language: 'ita' },
    ],
  },
  {
    id: 'food',
    label: 'Food, Water & Growing',
    items: [
      { key: 'foss.cooking_en_all', title: 'FOSS Cooking', description: 'Free recipe collection.', size: 30 * MB, language: 'eng' },
      { key: 'publicdomainrecipes.com_en_all', title: 'Public Domain Recipes', description: 'Community recipes.', size: 16 * MB, language: 'eng' },
      { key: 'based.cooking_en_all', title: 'Based Cooking', description: 'Simple recipes without the clutter.', size: 15 * MB, language: 'eng' },
      { key: 'cooking.stackexchange.com_en_all', title: 'Seasoned Advice', description: 'Cooking questions and answers, food safety included (Stack Exchange).', size: 220 * MB, language: 'eng' },
      { key: 'homebrew.stackexchange.com_en_all', title: 'Homebrewing Q&A', description: 'Brewing and fermenting (Stack Exchange).', size: 30 * MB, language: 'eng' },
      { key: 'gardening.stackexchange.com_en_all', title: 'Gardening Q&A', description: 'Growing food, plant care and pests (Stack Exchange).', size: 870 * MB, language: 'eng' },
      { key: 'gardenology.org_en_all', title: 'Gardenology', description: 'Plant encyclopedia for gardeners.', size: 100 * MB, language: 'eng' },
      { key: 'canadian-prepper_en_preppingfood', title: 'Prepping Food', description: 'Videos on long-term food storage and survival meals (Canadian Prepper).', size: 2.04 * GB, language: 'eng' },
      { key: 'gutenberg_en_lcc-s', title: 'Gutenberg: Agriculture', description: 'Public domain books on farming, animals, forestry and fishing (Project Gutenberg, class S).', size: 3.19 * GB, language: 'eng' },
    ],
  },
  {
    id: 'repair',
    label: 'Shelter / Repair / Off-grid',
    items: [
      { key: 'ifixit_en_all', title: 'iFixit', description: 'Repair guides for devices, vehicles and tools.', size: 3.97 * GB, language: 'eng' },
      { key: 'ifixit_de_all', title: 'iFixit (Deutsch)', description: 'Repair guides, in German.', size: 3.35 * GB, language: 'deu' },
      { key: 'ifixit_fr_all', title: 'iFixit (Français)', description: 'Repair guides, in French.', size: 3.4 * GB, language: 'fra' },
      { key: 'ifixit_it_all', title: 'iFixit (Italiano)', description: 'Repair guides, in Italian.', size: 3.39 * GB, language: 'ita' },
      { key: 'solar.lowtechmagazine.com_mul_all', title: 'Low-Tech Magazine', description: 'Low-tech and off-grid solutions.', size: 650 * MB, language: 'mul' },
      { key: '100r.co_en_all', title: 'Hundred Rabbits', description: 'Off-grid living and sailing.', size: 170 * MB, language: 'eng' },
      { key: 'cd3wdproject.org_en_all', title: 'CD3WD', description: 'Practical know-how for developing regions.', size: 530 * MB, language: 'eng' },
      { key: 'appropedia_en_all_maxi', title: 'Appropedia', description: 'Appropriate technology: water, sanitation, building, energy.', size: 540 * MB, language: 'eng' },
      { key: 'energypedia_en_all_maxi', title: 'energypedia', description: 'Solar, biomass, hydro and stoves for off-grid energy.', size: 740 * MB, language: 'eng' },
      { key: 'diy.stackexchange.com_en_all', title: 'Home Improvement Q&A', description: 'Wiring, plumbing, heating and building (Stack Exchange).', size: 1.94 * GB, language: 'eng' },
      { key: 'mechanics.stackexchange.com_en_all', title: 'Motor Vehicle Mechanics', description: 'Car and motorbike repair questions and answers (Stack Exchange).', size: 320 * MB, language: 'eng' },
      { key: 'bicycles.stackexchange.com_en_all', title: 'Bicycles Q&A', description: 'Bicycle repair and maintenance (Stack Exchange).', size: 460 * MB, language: 'eng' },
      { key: 'sustainability.stackexchange.com_en_all', title: 'Sustainable Living Q&A', description: 'Saving energy and resources at home (Stack Exchange).', size: 30 * MB, language: 'eng' },
      { key: 'gutenberg_en_lcc-t', title: 'Gutenberg: Technology', description: 'Public domain books on engineering, building, crafts and home economics (Project Gutenberg, class T).', size: 8.91 * GB, language: 'eng' },
    ],
  },
  {
    id: 'survival',
    label: 'General survival',
    items: [
      { key: 'trueprepper.com_en_all', title: 'True Prepper', description: 'Preparedness guides.', size: 1.33 * GB, language: 'eng' },
      { key: 'ready.gov_en_all', title: 'Ready.gov', description: 'Emergency preparedness (US government).', size: 1.92 * GB, language: 'eng' },
      { key: 'outdoors.stackexchange.com_en_all', title: 'The Great Outdoors Q&A', description: 'Camping, hiking, navigation and wilderness skills (Stack Exchange).', size: 130 * MB, language: 'eng' },
      { key: 'lrnselfreliance_en_all', title: 'Learning Self-Reliance', description: 'Videos on prepping, survival and beekeeping.', size: 3.7 * GB, language: 'eng' },
      { key: 'canadian-prepper_en_winterprepping', title: 'Winter Prepping', description: 'Videos on preparing for winter emergencies (Canadian Prepper).', size: 1.25 * GB, language: 'eng' },
      { key: 'canadian-prepper_en_bugoutroll', title: 'Bug-Out Roll', description: 'Videos on essential gear for a bug-out bag (Canadian Prepper).', size: 820 * MB, language: 'eng' },
      { key: 'armypubs_en_all', title: 'US Army publications', description: 'Field manuals and other US Army publications, survival and first aid included.', size: 7.67 * GB, language: 'eng' },
      { key: 'survivorlibrary.com_en_all', title: 'Survivor Library', description: 'Historic how-to books. Very large: only with plenty of room.', size: 205 * GB, language: 'eng' },
    ],
  },
  {
    id: 'radio',
    label: 'Radio / Electronics',
    items: [
      { key: 'rabbitwaves.ca_en_all', title: 'Rabbit Waves', description: 'Emergency radio and communication.', size: 80 * MB, language: 'eng' },
      { key: 'ham.stackexchange.com_en_all', title: 'Amateur Radio Q&A', description: 'Ham radio questions and answers (Stack Exchange).', size: 70 * MB, language: 'eng' },
      { key: 'electronics.stackexchange.com_en_all', title: 'Electronics Q&A', description: 'Circuits, power supplies and components (Stack Exchange).', size: 3.97 * GB, language: 'eng' },
      { key: 'raspberrypi.stackexchange.com_en_all', title: 'Raspberry Pi Q&A', description: 'Help with the Raspberry Pi (Stack Exchange).', size: 280 * MB, language: 'eng' },
    ],
  },
  {
    id: 'reference',
    label: 'General reference',
    items: [
      { key: 'wikipedia_en-simple_all_nopic', title: 'Simple English Wikipedia', description: 'The whole Simple English Wikipedia, without images.', size: 1.02 * GB, language: 'eng' },
      { key: 'wikipedia_en_top_nopic', title: 'Best of Wikipedia', description: "English Wikipedia's most read articles, without images.", size: 2.56 * GB, language: 'eng' },
      { key: 'wikipedia_en_all_nopic', title: 'Wikipedia (English)', description: 'The whole English Wikipedia, without images. Very large.', size: 49.07 * GB, language: 'eng' },
      { key: 'wikipedia_de_top_nopic', title: 'Das Beste von Wikipedia', description: "German Wikipedia's most read articles, without images.", size: 1.19 * GB, language: 'deu' },
      { key: 'wikipedia_de_all_nopic', title: 'Wikipedia (Deutsch)', description: 'The whole German Wikipedia, without images. Large.', size: 17.31 * GB, language: 'deu' },
      { key: 'wikipedia_fr_top_nopic', title: 'Le meilleur de Wikipédia', description: "French Wikipedia's most read articles, without images.", size: 1.38 * GB, language: 'fra' },
      { key: 'wikipedia_fr_all_nopic', title: 'Wikipédia (Français)', description: 'The whole French Wikipedia, without images. Large.', size: 12.03 * GB, language: 'fra' },
      { key: 'wikipedia_it_top_nopic', title: 'Il meglio di Wikipedia', description: "Italian Wikipedia's most read articles, without images.", size: 880 * MB, language: 'ita' },
      { key: 'wikipedia_it_all_nopic', title: 'Wikipedia (Italiano)', description: 'The whole Italian Wikipedia, without images. Large.', size: 10.01 * GB, language: 'ita' },
      { key: 'wiktionary_en_all_nopic', title: 'Wiktionary (English)', description: 'Dictionary with meanings, pronunciation and translations. Large.', size: 13.83 * GB, language: 'eng' },
      { key: 'wiktionary_de_all_nopic', title: 'Wiktionary (Deutsch)', description: 'German dictionary with meanings and translations.', size: 1.49 * GB, language: 'deu' },
      { key: 'wiktionary_fr_all_nopic', title: 'Wiktionnaire (Français)', description: 'French dictionary with meanings and translations.', size: 4.6 * GB, language: 'fra' },
      { key: 'wiktionary_it_all_nopic', title: 'Wikizionario (Italiano)', description: 'Italian dictionary with meanings and translations.', size: 470 * MB, language: 'ita' },
      { key: 'wikivoyage_en_all_nopic', title: 'Wikivoyage (English)', description: 'Travel guide: places, routes, getting around.', size: 260 * MB, language: 'eng' },
      { key: 'wikivoyage_de_all_nopic', title: 'Wikivoyage (Deutsch)', description: 'Travel guide, in German.', size: 200 * MB, language: 'deu' },
      { key: 'wikivoyage_fr_all_nopic', title: 'Wikivoyage (Français)', description: 'Travel guide, in French.', size: 60 * MB, language: 'fra' },
      { key: 'wikivoyage_it_all_nopic', title: 'Wikivoyage (Italiano)', description: 'Travel guide, in Italian.', size: 100 * MB, language: 'ita' },
    ],
  },
  {
    id: 'learning',
    label: 'Learning / Science',
    items: [
      { key: 'libretexts.org_en_math', title: 'Mathematics LibreTexts', description: 'Open textbooks, school to university.', size: 770 * MB, language: 'eng' },
      { key: 'libretexts.org_en_phys', title: 'Physics LibreTexts', description: 'Open textbooks on physics.', size: 520 * MB, language: 'eng' },
      { key: 'libretexts.org_en_chem', title: 'Chemistry LibreTexts', description: 'Open textbooks on chemistry.', size: 2.03 * GB, language: 'eng' },
      { key: 'libretexts.org_en_bio', title: 'Biology LibreTexts', description: 'Open textbooks on biology.', size: 2.09 * GB, language: 'eng' },
      { key: 'libretexts.org_en_geo', title: 'Geosciences LibreTexts', description: 'Open textbooks on geology, weather and climate.', size: 1.11 * GB, language: 'eng' },
      { key: 'libretexts.org_en_eng', title: 'Engineering LibreTexts', description: 'Open textbooks on engineering.', size: 630 * MB, language: 'eng' },
      { key: 'wikibooks_en_all_nopic', title: 'Wikibooks', description: 'Free textbooks and how-tos on every subject, without images.', size: 3.3 * GB, language: 'eng' },
      { key: 'vikidia_en_all_maxi', title: 'Vikidia (English)', description: 'Encyclopedia for children aged 8 to 13.', size: 70 * MB, language: 'eng' },
      { key: 'vikidia_fr_all_nopic', title: 'Vikidia (Français)', description: 'Encyclopedia for children aged 8 to 13, in French.', size: 100 * MB, language: 'fra' },
      { key: 'vikidia_it_all_nopic', title: 'Vikidia (Italiano)', description: 'Encyclopedia for children aged 8 to 13, in Italian.', size: 10 * MB, language: 'ita' },
    ],
  },
  {
    id: 'books',
    label: 'Literature',
    items: [
      { key: 'wikisource_en_all_nopic', title: 'Wikisource', description: 'Public domain texts: literature, history, laws, without images.', size: 3.64 * GB, language: 'eng' },
      { key: 'gutenberg_de_all', title: 'Projekt Gutenberg (Deutsch)', description: 'Every German book of Project Gutenberg.', size: 6.84 * GB, language: 'deu' },
      { key: 'gutenberg_fr_all', title: 'Projet Gutenberg (Français)', description: 'Every French book of Project Gutenberg.', size: 7.87 * GB, language: 'fra' },
      { key: 'gutenberg_it_all', title: 'Progetto Gutenberg (Italiano)', description: 'Every Italian book of Project Gutenberg.', size: 810 * MB, language: 'ita' },
      { key: 'gutenberg_en_all', title: 'Project Gutenberg (English)', description: 'Every English book of Project Gutenberg. Very large: only with plenty of room.', size: 206 * GB, language: 'eng' },
    ],
  },
];

/** The starter set: first aid, medicines and water (about 2.4 GB), offered as one tick on "Choose books". */
export const STARTER_SET = [
  'wikipedia_en_medicine_maxi',
  'irp.fas.org_en_military-medicine',
  'nhs.uk_en_medicines',
  'cd3wdproject.org_en_all',
];
