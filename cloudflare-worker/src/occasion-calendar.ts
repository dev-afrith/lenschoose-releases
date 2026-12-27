/**
 * Bilingual (English + Tamil) Festival & Special Occasion Calendar for LensChoose.
 * Zero paid APIs, zero external runtime dependencies, works across years without APK updates.
 *
 * All lunar / moon-sighting Islamic observances are explicitly marked `provisional`
 * until officially confirmed for Tamil Nadu / India. Provisional dates are NEVER sent.
 */

export type OccasionConfirmationStatus = 'confirmed' | 'provisional';
export type OccasionTone = 'celebratory' | 'solemn' | 'observance';

export interface OccasionTemplate {
  id: string;
  name: string;
  tone: OccasionTone;
  title: string;
  message: string;
  dateType: 'fixed' | 'annual';
  fixedMonthDay?: string; // MM-DD (evaluated in Asia/Kolkata)
  sourceNote: string;
  advanceGreetingEnabled?: boolean;
  advanceDays?: number;
  advanceTitleTemplate?: string;
  advanceMessageTemplate?: string;
  festivalGroupId?: string;
}

export interface AnnualOccasionDate {
  occasionId: string;
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  confirmationStatus: OccasionConfirmationStatus;
  source: string;
  note?: string;
}

export interface ResolvedOccasion extends OccasionTemplate {
  date: string; // YYYY-MM-DD (Asia/Kolkata)
  notificationId: string; // occasion_<id>_<YYYY-MM-DD> or ..._advance_3d
  confirmationStatus: OccasionConfirmationStatus;
  source: string;
  note?: string;
  isAdvanceGreeting?: boolean;
  targetFestivalDate?: string;
}

export const OCCASION_TEMPLATES: OccasionTemplate[] = [
  {
    id: 'new_year',
    name: 'New Year',
    tone: 'celebratory',
    title: 'Happy New Year! | இனிய புத்தாண்டு வாழ்த்துகள்!',
    message:
      'Wishing you a year filled with happiness, success and prosperity.\nஇந்த ஆண்டு மகிழ்ச்சி, வெற்றி மற்றும் வளம் நிறைந்த ஆண்டாக அமைய வாழ்த்துகள்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '01-01',
    sourceNote: 'Fixed Gregorian calendar date (January 1).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🎉 {days} Days Until New Year! | புத்தாண்டுக்கு இன்னும் {days} நாட்கள்!',
    advanceMessageTemplate:
      'A fresh beginning is just around the corner! Get ready to make {year} a year of happiness, success, good health and brighter moments.\nபுதிய தொடக்கம் நெருங்குகிறது! மகிழ்ச்சி, வெற்றி மற்றும் நல்ல ஆரோக்கியம் நிறைந்த புத்தாண்டை வரவேற்கத் தயாராகுங்கள்.\n— Krishna Eye Care',
  },
  {
    id: 'pongal',
    name: 'Pongal',
    tone: 'celebratory',
    title: 'Happy Pongal! | இனிய பொங்கல் வாழ்த்துகள்!',
    message:
      'May this harvest festival bring happiness and prosperity to your family.\nஉங்கள் குடும்பத்தில் மகிழ்ச்சியும் வளமும் பொங்க இனிய பொங்கல் வாழ்த்துகள்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Official Tamil Nadu Government public holiday notification (Thai Pongal).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    festivalGroupId: 'pongal_harvest',
    advanceTitleTemplate: '🌾 Pongal Is Just {days} Days Away! | பொங்கலுக்கு இன்னும் {days} நாட்கள்!',
    advanceMessageTemplate:
      'Get ready to celebrate the joy of harvest, gratitude and togetherness. May this Pongal bring happiness and prosperity to you and your family.\nஅறுவடைத் திருநாளை மகிழ்ச்சியுடன் வரவேற்போம்! உங்கள் குடும்பத்தில் மகிழ்ச்சியும் வளமும் பெருகட்டும்.\n— Krishna Eye Care',
  },
  {
    id: 'republic_day',
    name: 'Republic Day',
    tone: 'observance',
    title: 'Happy Republic Day! | குடியரசு தின வாழ்த்துகள்!',
    message:
      'Let us celebrate the unity and democratic values of our nation.\nநமது நாட்டின் ஒற்றுமையையும் ஜனநாயக மதிப்புகளையும் கொண்டாடுவோம்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '01-26',
    sourceNote: 'Fixed Indian national holiday (January 26).',
  },
  {
    id: 'womens_day',
    name: "Women's Day",
    tone: 'observance',
    title: "Happy Women's Day! | இனிய மகளிர் தின வாழ்த்துகள்!",
    message:
      'Celebrating the strength, achievements and contributions of women everywhere.\nபெண்களின் வலிமை, சாதனைகள் மற்றும் பங்களிப்புகளைப் போற்றுவோம்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '03-08',
    sourceNote: 'Fixed international observance (March 8).',
  },
  {
    id: 'ramzan',
    name: 'Ramzan / Eid al-Fitr',
    tone: 'celebratory',
    title: 'Eid Mubarak! | இனிய ரம்ஜான் வாழ்த்துகள்!',
    message:
      'Wishing you and your family peace, happiness and blessings.\nஉங்களுக்கும் உங்கள் குடும்பத்தினருக்கும் அமைதியும் மகிழ்ச்சியும் நிறைந்த ரம்ஜான் வாழ்த்துகள்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'India / Tamil Nadu crescent moon-sighting announcement required.',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🌙 Eid al-Fitr Is {days} Days Away! | ரம்ஜான் பண்டிகைக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'As Ramadan draws to a close, may the upcoming Eid al-Fitr {year} bring peace, gratitude and joyful moments with your loved ones.\nரம்ஜான் திருநாள் நெருங்குகிறது! அன்பும் அமைதியும் மகிழ்ச்சியும் நிறைந்த ஈத் பெருநாளை வரவேற்கத் தயாராகுங்கள்.\n— Krishna Eye Care',
  },
  {
    id: 'good_friday',
    name: 'Good Friday',
    tone: 'solemn',
    title: 'Good Friday | புனித வெள்ளி',
    message:
      'May this day of reflection bring peace, compassion and hope.\nஇந்தப் புனித நாள் அமைதியையும் இரக்கத்தையும் நம்பிக்கையையும் அளிக்கட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Official Tamil Nadu Government holiday / Christian liturgical calendar.',
  },
  {
    id: 'tamil_new_year',
    name: 'Tamil New Year',
    tone: 'celebratory',
    title: 'Happy Tamil New Year! | இனிய தமிழ் புத்தாண்டு வாழ்த்துகள்!',
    message:
      'May this new year bring peace, happiness and prosperity.\nஇந்தப் புத்தாண்டு அமைதி, மகிழ்ச்சி மற்றும் வளத்தைக் கொண்டு வரட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Official Tamil Nadu Government public holiday notification (Puthandu).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🌸 {days} Days Until Tamil New Year! | தமிழ் புத்தாண்டுக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Puthandu {year} is almost here! Get ready to welcome a year of renewed hope, harmony and bright beginnings with your family.\nதமிழ் புத்தாண்டு நெருங்குகிறது! புதிய நம்பிக்கையும் ஒற்றுமையும் வளமும் நிறைந்த ஆண்டை மகிழ்ச்சியுடன் வரவேற்போம்.\n— Krishna Eye Care',
  },
  {
    id: 'may_day',
    name: 'May Day',
    tone: 'observance',
    title: 'Happy Labour Day! | இனிய உழைப்பாளர் தின வாழ்த்துகள்!',
    message:
      'Celebrating the dedication and contributions of every hardworking individual.\nஒவ்வொரு உழைப்பாளரின் அர்ப்பணிப்பையும் பங்களிப்பையும் போற்றுவோம்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '05-01',
    sourceNote: 'Fixed Tamil Nadu / international public holiday (May 1).',
  },
  {
    id: 'bakrid',
    name: 'Bakrid / Eid al-Adha',
    tone: 'celebratory',
    title: 'Eid al-Adha Mubarak! | இனிய பக்ரீத் வாழ்த்துகள்!',
    message:
      'May this occasion bring peace, kindness and blessings to everyone.\nஇந்த இனிய நாள் அனைவருக்கும் அமைதியையும் அன்பையும் நன்மைகளையும் அளிக்கட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'India / Tamil Nadu crescent moon-sighting announcement required.',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🌙 Bakrid Is {days} Days Away! | பக்ரீத் பண்டிகைக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Eid al-Adha {year} is approaching! May the spirit of kindness, generosity and togetherness fill your upcoming celebrations.\nபக்ரீத் திருநாள் நெருங்குகிறது! கருணையும் அன்பும் அமைதியும் நிறைந்த நன்னாளை வரவேற்போம்.\n— Krishna Eye Care',
  },
  {
    id: 'muharram',
    name: 'Muharram',
    tone: 'solemn',
    title: 'Muharram | முஹர்ரம் நினைவு நாள்',
    message:
      'May this solemn occasion inspire peace, patience and compassion.\nஇந்த நினைவு நாள் அமைதியையும் பொறுமையையும் இரக்கத்தையும் வளர்க்கட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'India / Tamil Nadu Ashura crescent moon-sighting announcement required.',
  },
  {
    id: 'independence_day',
    name: 'Independence Day',
    tone: 'observance',
    title: 'Happy Independence Day! | சுதந்திர தின வாழ்த்துகள்!',
    message:
      'Let us celebrate our freedom, unity and national pride.\nநமது சுதந்திரத்தையும் ஒற்றுமையையும் நாட்டின் பெருமையையும் கொண்டாடுவோம்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '08-15',
    sourceNote: 'Fixed Indian national holiday (August 15).',
  },
  {
    id: 'milad_un_nabi',
    name: 'Milad-un-Nabi',
    tone: 'observance',
    title: 'Milad-un-Nabi | மீலாதுன் நபி',
    message:
      'May this occasion inspire kindness, peace and compassion.\nஇந்த இனிய நாள் அன்பையும் அமைதியையும் இரக்கத்தையும் வளர்க்கட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'India / Tamil Nadu crescent moon-sighting announcement required.',
  },
  {
    id: 'krishna_jayanthi',
    name: 'Krishna Jayanthi',
    tone: 'celebratory',
    title: 'Happy Krishna Jayanthi! | இனிய கிருஷ்ண ஜெயந்தி வாழ்த்துகள்!',
    message:
      'May the blessings of Lord Krishna bring joy, wisdom and harmony to your home.\nகண்ணனின் அருள் உங்கள் இல்லத்தில் மகிழ்ச்சி, ஞானம் மற்றும் ஒற்றுமையைக் கொண்டு வரட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Tamil Nadu / Indian Panchangam observance (Gokulashtami).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🦚 {days} Days Until Krishna Jayanthi! | கிருஷ்ண ஜெயந்திக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Krishna Jayanthi {year} is just around the corner! Get ready to celebrate devotion, joy and festive traditions with your family.\nகிருஷ்ண ஜெயந்தி நெருங்குகிறது! பக்தியும் மகிழ்ச்சியும் நிறைந்த திருநாளைக் குடும்பத்துடன் கொண்டாடத் தயாராகுங்கள்.\n— Krishna Eye Care',
  },
  {
    id: 'vinayagar_chaturthi',
    name: 'Vinayagar Chaturthi',
    tone: 'celebratory',
    title: 'Happy Vinayagar Chaturthi! | விநாயகர் சதுர்த்தி வாழ்த்துகள்!',
    message:
      'Wishing you happiness, wisdom and success in all your endeavours.\nஉங்கள் முயற்சிகள் அனைத்திலும் மகிழ்ச்சியும் அறிவும் வெற்றியும் கிடைக்க வாழ்த்துகள்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Official Tamil Nadu Government public holiday notification.',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🐘 {days} Days Until Vinayagar Chaturthi! | விநாயகர் சதுர்த்திக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Vinayagar Chaturthi {year} is almost here! May the upcoming celebration bring auspicious beginnings, wisdom and positivity to your home.\nவிநாயகர் சதுர்த்தி நெருங்குகிறது! புதிய தொடக்கங்களும் நல்வாழ்வும் மகிழ்ச்சியும் உங்கள் இல்லத்தில் பெருகட்டும்.\n— Krishna Eye Care',
  },
  {
    id: 'onam',
    name: 'Onam',
    tone: 'celebratory',
    title: 'Happy Onam! | இனிய ஓணம் வாழ்த்துகள்!',
    message:
      'May Onam bring happiness, harmony and prosperity to your home.\nஓணம் பண்டிகை உங்கள் இல்லத்தில் மகிழ்ச்சியையும் ஒற்றுமையையும் வளத்தையும் கொண்டு வரட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Thiruvonam observance date (regional Kerala / South India calendar).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🌼 Onam Is Just {days} Days Away! | ஓணம் பண்டிகைக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Thiruvonam {year} is nearly here! Get ready for colourful pookkalam, warm feasts and joyful moments with your loved ones.\nஓணம் திருநாள் நெருங்குகிறது! அன்பும் ஒற்றுமையும் மகிழ்ச்சியும் நிறைந்த கொண்டாட்டத்திற்குத் தயாராகுங்கள்.\n— Krishna Eye Care',
  },
  {
    id: 'gandhi_jayanti',
    name: 'Gandhi Jayanti',
    tone: 'observance',
    title: 'Gandhi Jayanti | காந்தி ஜெயந்தி',
    message:
      'Let us remember the values of truth, peace and non-violence.\nஉண்மை, அமைதி மற்றும் அகிம்சையின் மதிப்புகளை நினைவுகூர்வோம்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '10-02',
    sourceNote: 'Fixed Indian national holiday (October 2).',
  },
  {
    id: 'ayudha_pooja',
    name: 'Ayudha Pooja',
    tone: 'celebratory',
    title: 'Happy Ayudha Pooja! | இனிய ஆயுத பூஜை வாழ்த்துகள்!',
    message:
      'May your work and efforts bring continued success and prosperity.\nஉங்கள் தொழிலும் முயற்சிகளும் தொடர்ந்து வெற்றியையும் வளத்தையும் தரட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Official Tamil Nadu Government public holiday notification.',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    festivalGroupId: 'navaratri_pooja',
    advanceTitleTemplate: '🙏 {days} Days Until Ayudha Pooja! | ஆயுத பூஜைக்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Ayudha Pooja {year} is just days away! Get ready to honour your craft, celebrate gratitude and welcome continued success.\nஆயுத பூஜை நெருங்குகிறது! நன்றியுணர்வுடனும் மகிழ்ச்சியுடனும் நமது உழைப்பையும் வெற்றியையும் கொண்டாடுவோம்.\n— Krishna Eye Care',
  },
  {
    id: 'diwali',
    name: 'Diwali',
    tone: 'celebratory',
    title: 'Happy Diwali! | இனிய தீபாவளி வாழ்த்துகள்!',
    message:
      'May the festival of lights fill your life with happiness and prosperity.\nதீப ஒளி உங்கள் வாழ்வில் மகிழ்ச்சியையும் வளத்தையும் நிரப்பட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Official Tamil Nadu Government public holiday notification (Deepavali).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🪔 {days} Days Until Deepavali! | தீபாவளிக்கு இன்னும் {days} நாட்கள்!',
    advanceMessageTemplate:
      'The Festival of Lights is almost here! Get ready to celebrate brighter moments, happiness and beautiful memories with your loved ones.\nஒளியின் திருநாள் நெருங்குகிறது! உங்கள் அன்புக்குரியவர்களுடன் மகிழ்ச்சியான தருணங்களைக் கொண்டாடத் தயாராகுங்கள்.\n— Krishna Eye Care',
  },
  {
    id: 'karthigai_deepam',
    name: 'Karthigai Deepam',
    tone: 'celebratory',
    title: 'Happy Karthigai Deepam! | இனிய கார்த்திகை தீபம் வாழ்த்துகள்!',
    message:
      'May the sacred lamps of Karthigai Deepam illuminate your home with peace and prosperity.\nகார்த்திகை தீப ஒளி உங்கள் இல்லத்தில் அமைதியையும் வளத்தையும் மகிழ்ச்சியையும் ஏற்றட்டும்.\n— Krishna Eye Care',
    dateType: 'annual',
    sourceNote: 'Tamil Nadu Karthigai Deepam observance (Tiruvannamalai Mahadeepam).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🪔 {days} Days Until Karthigai Deepam! | கார்த்திகை தீபத்திற்கு {days} நாட்கள்!',
    advanceMessageTemplate:
      'Karthigai Deepam {year} is almost here! Get ready to light up your home with warmth, serenity and festive joy.\nகார்த்திகை தீபத் திருநாள் நெருங்குகிறது! உங்கள் இல்லத்தை ஒளியாலும் மகிழ்ச்சியாலும் அலங்கரிக்கத் தயாராகுங்கள்.\n— Krishna Eye Care',
  },
  {
    id: 'christmas',
    name: 'Christmas',
    tone: 'celebratory',
    title: 'Merry Christmas! | இனிய கிறிஸ்துமஸ் வாழ்த்துகள்!',
    message:
      'Wishing you and your family a joyful and peaceful Christmas.\nஉங்களுக்கும் உங்கள் குடும்பத்தினருக்கும் மகிழ்ச்சியும் அமைதியும் நிறைந்த கிறிஸ்துமஸ் வாழ்த்துகள்.\n— Krishna Eye Care',
    dateType: 'fixed',
    fixedMonthDay: '12-25',
    sourceNote: 'Fixed Gregorian calendar date (December 25).',
    advanceGreetingEnabled: true,
    advanceDays: 3,
    advanceTitleTemplate: '🎄 Christmas Is Just {days} Days Away! | கிறிஸ்துமஸுக்கு இன்னும் {days} நாட்கள்!',
    advanceMessageTemplate:
      'The festive season is almost here! May the upcoming Christmas bring peace, happiness and wonderful moments to you and your family.\nகிறிஸ்துமஸ் பண்டிகை நெருங்குகிறது! உங்கள் குடும்பத்தில் அமைதியும் மகிழ்ச்சியும் நிறைந்திருக்கட்டும்.\n— Krishna Eye Care',
  },
];

/**
 * Verified annual dates for changing occasions.
 * Add each new year's official entries here without rebuilding or updating any APK.
 *
 * IMPORTANT: Provisional moon-sighting dates are NEVER sent automatically until
 * updated to `confirmationStatus: 'confirmed'` after regional announcement.
 */
export const ANNUAL_OCCASION_DATES: Record<number, AnnualOccasionDate[]> = {
  2027: [
    {
      occasionId: 'pongal',
      date: '2027-01-15',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu Govt Public Holidays 2027 — G.O. (Ms.) No. 613',
    },
    {
      occasionId: 'ramzan',
      date: '2027-03-10',
      confirmationStatus: 'provisional',
      source: 'Tentative India astronomical calendar',
      note: 'Subject to regional crescent moon sighting. Verify & flip to confirmed before 2027-03-10.',
    },
    {
      occasionId: 'good_friday',
      date: '2027-03-26',
      confirmationStatus: 'confirmed',
      source: 'Official India / Christian liturgical calendar 2027',
    },
    {
      occasionId: 'tamil_new_year',
      date: '2027-04-14',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu Govt Public Holidays 2027 — G.O. (Ms.) No. 613',
    },
    {
      occasionId: 'bakrid',
      date: '2027-05-17',
      confirmationStatus: 'provisional',
      source: 'Tentative India astronomical calendar',
      note: 'Subject to regional crescent moon sighting. Verify & flip to confirmed before 2027-05-17.',
    },
    {
      occasionId: 'muharram',
      date: '2027-06-15',
      confirmationStatus: 'provisional',
      source: 'Tamil Nadu Govt Public Holidays 2027 — G.O. (Ms.) No. 613 (tentative lunar)',
      note: 'Subject to regional crescent moon sighting. Verify & flip to confirmed before 2027-06-15.',
    },
    {
      occasionId: 'milad_un_nabi',
      date: '2027-08-15',
      confirmationStatus: 'provisional',
      source: 'Tentative India astronomical calendar',
      note: 'Subject to regional moon sighting. Coincides with Independence Day (separate notification if confirmed).',
    },
    {
      occasionId: 'krishna_jayanthi',
      date: '2027-08-25',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu / Indian Panchangam 2027 (Gokulashtami — Wednesday, 25 Aug 2027).',
    },
    {
      occasionId: 'vinayagar_chaturthi',
      date: '2027-09-04',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu Govt Public Holidays 2027 — G.O. (Ms.) No. 613',
    },
    {
      occasionId: 'onam',
      date: '2027-09-12',
      confirmationStatus: 'confirmed',
      source: 'Thiruvonam regional calendar 2027 (calendarindia.co.in)',
    },
    {
      occasionId: 'ayudha_pooja',
      date: '2027-10-08',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu Govt Public Holidays 2027 — G.O. (Ms.) No. 613',
    },
    {
      occasionId: 'diwali',
      date: '2027-10-28',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu Govt Public Holidays 2027 — G.O. (Ms.) No. 613',
    },
    {
      occasionId: 'karthigai_deepam',
      date: '2027-12-12',
      confirmationStatus: 'confirmed',
      source: 'Tamil Nadu Panchangam 2027 (Karthigai Deepam — Sunday, 12 Dec 2027).',
    },
  ],
};

const TEMPLATE_BY_ID = new Map<string, OccasionTemplate>(
  OCCASION_TEMPLATES.map((t) => [t.id, t]),
);

/**
 * Converts a UTC epoch timestamp (ms) into an Asia/Kolkata (IST, UTC+05:30) YYYY-MM-DD date string.
 * India does not observe Daylight Saving Time, so the offset is strictly +330 minutes.
 */
/**
 * Calculates Good Friday (2 days before Gregorian Easter Sunday) for any year >= 1900
 * using the Meeus/Jones/Butcher computus algorithm.
 */
export function calculateGoodFridayDate(year: number): string {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31); // 3=March, 4=April
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  const easterUtc = Date.UTC(year, month - 1, day);
  const goodFriday = new Date(easterUtc - 2 * 86400 * 1000);
  const mm = String(goodFriday.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(goodFriday.getUTCDate()).padStart(2, '0');
  return `${year}-${mm}-${dd}`;
}

export function getIstDateString(utcMs: number): string {
  const istOffsetMs = (5 * 60 + 30) * 60 * 1000;
  const d = new Date(utcMs + istOffsetMs);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function buildOccasionNotificationId(occasionId: string, istDate: string): string {
  return `occasion_${occasionId}_${istDate}`;
}

export function buildAdvanceOccasionNotificationId(
  occasionId: string,
  targetFestivalDate: string,
  advanceDays: number,
): string {
  return `occasion_${occasionId}_${targetFestivalDate}_advance_${advanceDays}d`;
}

/**
 * Adds a signed number of calendar days to an IST YYYY-MM-DD date using pure UTC date math.
 */
export function addDaysToIstDate(istDate: string, days: number): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(istDate);
  if (!match) return istDate;
  const d = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + days));
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function resolveDayOnlyOccasions(
  istDate: string,
  annualMap: Record<number, AnnualOccasionDate[]>,
): { confirmed: ResolvedOccasion[]; provisional: ResolvedOccasion[] } {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(istDate);
  if (!match) {
    return { confirmed: [], provisional: [] };
  }
  const year = Number(match[1]);
  const monthDay = `${match[2]}-${match[3]}`;

  const confirmed: ResolvedOccasion[] = [];
  const provisional: ResolvedOccasion[] = [];

  // 1. Fixed-date occasions (valid every year automatically)
  for (const tmpl of OCCASION_TEMPLATES) {
    if (tmpl.dateType === 'fixed' && tmpl.fixedMonthDay === monthDay) {
      confirmed.push({
        ...tmpl,
        date: istDate,
        notificationId: buildOccasionNotificationId(tmpl.id, istDate),
        confirmationStatus: 'confirmed',
        source: tmpl.sourceNote,
      });
    }
  }

  // 2. Annual changing-date occasions (STRICTLY for exact matching year)
  const yearEntries = annualMap[year] ?? [];
  let hasExplicitGoodFriday = false;
  for (const entry of yearEntries) {
    if (entry.occasionId === 'good_friday') hasExplicitGoodFriday = true;
    if (entry.date !== istDate) continue;
    const tmpl = TEMPLATE_BY_ID.get(entry.occasionId);
    if (!tmpl) continue;
    const resolved: ResolvedOccasion = {
      ...tmpl,
      date: istDate,
      notificationId: buildOccasionNotificationId(tmpl.id, istDate),
      confirmationStatus: entry.confirmationStatus,
      source: entry.source,
      note: entry.note,
    };
    if (entry.confirmationStatus === 'confirmed') {
      confirmed.push(resolved);
    } else {
      provisional.push(resolved);
    }
  }

  // 3. Algorithmic Good Friday for future years when no explicit annual override exists
  if (!hasExplicitGoodFriday && calculateGoodFridayDate(year) === istDate) {
    const gfTmpl = TEMPLATE_BY_ID.get('good_friday');
    if (gfTmpl) {
      confirmed.push({
        ...gfTmpl,
        date: istDate,
        notificationId: buildOccasionNotificationId(gfTmpl.id, istDate),
        confirmationStatus: 'confirmed',
        source: 'Gregorian Easter computus calculation (Easter Sunday minus 2 days)',
      });
    }
  }

  return { confirmed, provisional };
}

/**
 * Returns all festival-day occasions and 3-day advance greetings matching `istDate` (YYYY-MM-DD),
 * separated into `confirmed` (safe to send) and `provisional` (logged & safely skipped).
 */
export function resolveOccasionsForDate(
  istDate: string,
  annualMap: Record<number, AnnualOccasionDate[]> = ANNUAL_OCCASION_DATES,
): { confirmed: ResolvedOccasion[]; provisional: ResolvedOccasion[] } {
  const { confirmed, provisional } = resolveDayOnlyOccasions(istDate, annualMap);

  const seenAdvanceGroups = new Set<string>();
  for (const tmpl of OCCASION_TEMPLATES) {
    if (!tmpl.advanceGreetingEnabled || !tmpl.advanceTitleTemplate || !tmpl.advanceMessageTemplate) {
      continue;
    }
    const days = tmpl.advanceDays ?? 3;
    const targetDate = addDaysToIstDate(istDate, days);
    const targetYear = Number(targetDate.slice(0, 4));
    const targetResolved = resolveDayOnlyOccasions(targetDate, annualMap);

    const matchedConfirmed = targetResolved.confirmed.find((o) => o.id === tmpl.id);
    if (matchedConfirmed) {
      const groupKey = tmpl.festivalGroupId ?? tmpl.id;
      if (seenAdvanceGroups.has(groupKey)) continue;
      seenAdvanceGroups.add(groupKey);

      const title = tmpl.advanceTitleTemplate
        .replace(/\{year\}/g, String(targetYear))
        .replace(/\{days\}/g, String(days));
      const message = tmpl.advanceMessageTemplate
        .replace(/\{year\}/g, String(targetYear))
        .replace(/\{days\}/g, String(days));

      confirmed.push({
        ...tmpl,
        title,
        message,
        date: istDate,
        targetFestivalDate: targetDate,
        isAdvanceGreeting: true,
        notificationId: buildAdvanceOccasionNotificationId(tmpl.id, targetDate, days),
        confirmationStatus: 'confirmed',
        source: matchedConfirmed.source,
        note: matchedConfirmed.note,
      });
      continue;
    }

    const matchedProvisional = targetResolved.provisional.find((o) => o.id === tmpl.id);
    if (matchedProvisional) {
      provisional.push({
        ...matchedProvisional,
        date: istDate,
        targetFestivalDate: targetDate,
        isAdvanceGreeting: true,
        notificationId: buildAdvanceOccasionNotificationId(tmpl.id, targetDate, days),
      });
    }
  }

  return { confirmed, provisional };
}

/**
 * Reports changing-date occasions that do not yet have a `confirmed` entry
 * for the requested year. Ensures future years never silently reuse old dates.
 */
export function getUnresolvedAnnualOccasionsForYear(
  year: number,
  annualMap: Record<number, AnnualOccasionDate[]> = ANNUAL_OCCASION_DATES,
): string[] {
  const confirmedIds = new Set(
    (annualMap[year] ?? [])
      .filter((e) => e.confirmationStatus === 'confirmed')
      .map((e) => e.occasionId),
  );
  // Good Friday is computed algorithmically for every year
  confirmedIds.add('good_friday');
  return OCCASION_TEMPLATES.filter((t) => t.dateType === 'annual' && !confirmedIds.has(t.id)).map(
    (t) => t.id,
  );
}
