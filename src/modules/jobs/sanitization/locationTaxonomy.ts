export interface LocationMetadata {
  countryCode: string;
  countryName: string;
  countryPattern: RegExp;
  cities: Array<{ name: string; pattern: RegExp }>;
}

const c = (name: string, pattern: RegExp) => ({ name, pattern });

export const ARAB_LOCATION_TAXONOMY: LocationMetadata[] = [
  {
    countryCode: 'SA',
    countryName: 'Saudi Arabia',
    countryPattern: /(?:\b(saudi\s*arabia|saudi|ksa)\b|(?:السعودية|المملكة العربية السعودية))/i,
    cities: [
      c('Riyadh', /(?:\briyadh\b|الرياض)/i),
      c('Jeddah', /(?:\bjeddah\b|جدة)/i),
      c('Dammam', /(?:\bdammam\b|الدمام)/i),
      c('Khobar', /(?:\bkhobar\b|الخبر)/i),
      c('Mecca', /(?:\b(mecca|makkah)\b|(?:مكة|مكة المكرمة))/i),
      c('Medina', /(?:\b(medina|madinah)\b|(?:المدينة|المدينة المنورة))/i),
    ],
  },
  {
    countryCode: 'AE',
    countryName: 'United Arab Emirates',
    countryPattern:
      /(?:\b(uae|united\s*arab\s*emirates|emirates)\b|(?:الإمارات|الامارات|دولة الإمارات العربية المتحدة))/i,
    cities: [
      c('Dubai', /(?:\bdubai\b|دبي)/i),
      c('Abu Dhabi', /(?:\babu\s*dhabi\b|(?:أبوظبي|ابوظبي))/i),
      c('Sharjah', /(?:\bsharjah\b|الشارقة)/i),
      c('Ajman', /(?:\bajman\b|عجمان)/i),
    ],
  },
  {
    countryCode: 'EG',
    countryName: 'Egypt',
    countryPattern: /(?:\begypt\b|(?:مصر|جمهورية مصر العربية))/i,
    cities: [
      c('Cairo', /(?:\bcairo\b|القاهرة)/i),
      c('Alexandria', /(?:\b(alexandria|alex)\b|(?:الإسكندرية|الاسكندرية))/i),
      c('Giza', /(?:\bgiza\b|الجيزة)/i),
      c('Mansoura', /(?:\bmansoura\b|المنصورة)/i),
      c('Tanta', /(?:\btanta\b|طنطا)/i),
    ],
  },
  {
    countryCode: 'JO',
    countryName: 'Jordan',
    countryPattern: /(?:\bjordan\b|(?:الأردن|الاردن|المملكة الأردنية الهاشمية))/i,
    cities: [
      c('Amman', /(?:\bamman\b|عمان)/i),
      c('Zarqa', /(?:\bzarqa\b|الزرقاء)/i),
      c('Irbid', /(?:\birbid\b|(?:إربد|اربد))/i),
    ],
  },
  {
    countryCode: 'KW',
    countryName: 'Kuwait',
    countryPattern: /(?:\bkuwait\b|(?:الكويت|دولة الكويت))/i,
    cities: [
      c('Kuwait City', /(?:\bkuwait\s*city\b|مدينة الكويت)/i),
      c('Hawally', /(?:\bhawally\b|حولي)/i),
    ],
  },
  {
    countryCode: 'QA',
    countryName: 'Qatar',
    countryPattern: /(?:\bqatar\b|(?:قطر|دولة قطر))/i,
    cities: [c('Doha', /(?:\bdoha\b|الدوحة)/i), c('Al Rayyan', /(?:\bal\s*rayyan\b|الريان)/i)],
  },
  {
    countryCode: 'BH',
    countryName: 'Bahrain',
    countryPattern: /(?:\bbahrain\b|(?:البحرين|مملكة البحرين))/i,
    cities: [c('Manama', /(?:\bmanama\b|المنامة)/i)],
  },
  {
    countryCode: 'OM',
    countryName: 'Oman',
    countryPattern: /(?:\boman\b|(?:عُمان|عمان|سلطنة عُمان|سلطنة عمان))/i,
    cities: [c('Muscat', /(?:\bmuscat\b|مسقط)/i)],
  },
  {
    countryCode: 'LB',
    countryName: 'Lebanon',
    countryPattern: /(?:\blebanon\b|(?:لبنان|الجمهورية اللبنانية))/i,
    cities: [c('Beirut', /(?:\bbeirut\b|بيروت)/i), c('Tripoli', /(?:\btripoli\b|طرابلس)/i)],
  },
  {
    countryCode: 'MA',
    countryName: 'Morocco',
    countryPattern: /(?:\bmorocco\b|(?:المغرب|المملكة المغربية))/i,
    cities: [
      c('Casablanca', /(?:\bcasablanca\b|الدار البيضاء)/i),
      c('Rabat', /(?:\brabat\b|الرباط)/i),
      c('Marrakesh', /(?:\bmarrakesh\b|مراكش)/i),
      c('Tangier', /(?:\btangier\b|طنجة)/i),
    ],
  },
  {
    countryCode: 'TN',
    countryName: 'Tunisia',
    countryPattern: /(?:\btunisia\b|(?:تونس|الجمهورية التونسية))/i,
    cities: [
      c('Tunis', /(?:\btunis\b|مدينة تونس)/i),
      c('Sousse', /(?:\bsousse\b|سوسة)/i),
      c('Sfax', /(?:\bsfax\b|صفاقس)/i),
    ],
  },
  {
    countryCode: 'DZ',
    countryName: 'Algeria',
    countryPattern: /(?:\balgeria\b|(?:الجزائر|الجمهورية الجزائرية))/i,
    cities: [c('Algiers', /(?:\balgiers\b|مدينة الجزائر)/i), c('Oran', /(?:\boran\b|وهران)/i)],
  },
  {
    countryCode: 'IQ',
    countryName: 'Iraq',
    countryPattern: /(?:\biraq\b|(?:العراق|جمهورية العراق))/i,
    cities: [
      c('Baghdad', /(?:\bbaghdad\b|بغداد)/i),
      c('Erbil', /(?:\berbil\b|(?:أربيل|اربيل))/i),
      c('Basra', /(?:\bbasra\b|البصرة)/i),
    ],
  },
  {
    countryCode: 'PS',
    countryName: 'Palestine',
    countryPattern: /(?:\bpalestine\b|(?:فلسطين|دولة فلسطين))/i,
    cities: [
      c('Gaza', /(?:\bgaza\b|غزة)/i),
      c('Ramallah', /(?:\bramallah\b|رام الله)/i),
      c('Jerusalem', /(?:\bjerusalem\b|القدس)/i),
    ],
  },
];

export const INTERNATIONAL_LOCATION_TAXONOMY: LocationMetadata[] = [
  {
    countryCode: 'US',
    countryName: 'United States',
    countryPattern: /\b(usa|united\s*states|u\.s\.a?|us\s*only|america)\b/i,
    cities: [
      c('New York', /\b(new\s*york|nyc)\b/i),
      c('San Francisco', /\b(san\s*francisco|sf)\b/i),
      c('Seattle', /\b(seattle)\b/i),
      c('Austin', /\b(austin)\b/i),
      c('Boston', /\b(boston)\b/i),
      c('Chicago', /\b(chicago)\b/i),
      c('Los Angeles', /\b(los\s*angeles|la)\b/i),
    ],
  },
  {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    countryPattern: /\b(uk|united\s*kingdom|great\s*britain|britain|england)\b/i,
    cities: [
      c('London', /\b(london)\b/i),
      c('Manchester', /\b(manchester)\b/i),
      c('Birmingham', /\b(birmingham)\b/i),
      c('Edinburgh', /\b(edinburgh)\b/i),
    ],
  },
  {
    countryCode: 'DE',
    countryName: 'Germany',
    countryPattern: /\b(germany|deutschland)\b/i,
    cities: [
      c('Berlin', /\b(berlin)\b/i),
      c('Munich', /\b(munich|münchen)\b/i),
      c('Frankfurt', /\b(frankfurt)\b/i),
      c('Hamburg', /\b(hamburg)\b/i),
    ],
  },
  {
    countryCode: 'CA',
    countryName: 'Canada',
    countryPattern: /\b(canada)\b/i,
    cities: [
      c('Toronto', /\b(toronto)\b/i),
      c('Vancouver', /\b(vancouver)\b/i),
      c('Montreal', /\b(montreal)\b/i),
      c('Ottawa', /\b(ottawa)\b/i),
    ],
  },
  {
    countryCode: 'FR',
    countryName: 'France',
    countryPattern: /\b(france)\b/i,
    cities: [c('Paris', /\b(paris)\b/i), c('Lyon', /\b(lyon)\b/i)],
  },
  {
    countryCode: 'NL',
    countryName: 'Netherlands',
    countryPattern: /\b(netherlands|holland)\b/i,
    cities: [c('Amsterdam', /\b(amsterdam)\b/i), c('Rotterdam', /\b(rotterdam)\b/i)],
  },
  {
    countryCode: 'AU',
    countryName: 'Australia',
    countryPattern: /\b(australia)\b/i,
    cities: [
      c('Sydney', /\b(sydney)\b/i),
      c('Melbourne', /\b(melbourne)\b/i),
      c('Brisbane', /\b(brisbane)\b/i),
    ],
  },
];

export const LOCATION_TAXONOMY: LocationMetadata[] = [
  ...ARAB_LOCATION_TAXONOMY,
  ...INTERNATIONAL_LOCATION_TAXONOMY,
];
