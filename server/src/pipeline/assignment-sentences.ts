import type { Language } from '@volingo/shared';

// Every test sentence from the assignment PDF, with what the translation must
// keep, a correct translation and, where the sentence carries a number or a
// name, a wrong one that the internal reviewer must hold.
// Used by assignment-sentences.test.ts and by `npm run check:sentences`.

export type Name = { source: string; target: string };
export interface Case {
  sentence: string;
  source: Language;
  mustKeep: string;
  good: string;
  goodNames?: Name[];
  bad?: string;
  badNames?: Name[];
  sensitive?: boolean;
}

export const ASSIGNMENT_SENTENCES: Case[] = [
  {
    sentence: 'إزيك يا باشا، عامل إيه؟',
    source: 'ar-EG',
    mustKeep: 'A friendly greeting; "pasha" is not a title',
    good: "Hey man, how's it going?",
  },
  {
    sentence: 'عايز أحجز ميعاد يوم الخميس الساعة اتنين ونص الضهر',
    source: 'ar-EG',
    mustKeep: 'Thursday, 2:30 pm',
    good: "I'd like to book an appointment on Thursday at 2:30 PM.",
    bad: "I'd like to book an appointment on Thursday at 2:00 PM.",
  },
  {
    sentence: 'عايز أحجز ميعاد يوم الخميس الساعة اتنين ونص الضهر',
    source: 'ar-EG',
    mustKeep: 'Thursday, 2:30 pm (into French, 24-hour clock)',
    good: 'Je voudrais prendre rendez-vous jeudi à 14 h 30.',
    bad: 'Je voudrais prendre rendez-vous jeudi à 15 h 30.',
  },
  {
    sentence: 'السعر ميتين وخمسين يورو، مش ميتين وخمستاشر',
    source: 'ar-EG',
    mustKeep: 'EUR 250, distinguishing 250 from 215',
    good: 'The price is €250, not €215.',
    bad: 'The price is €215, not €215.',
  },
  {
    // The recogniser may write the numbers as digits instead of words.
    sentence: 'السعر 250 يورو، مش 215',
    source: 'ar-EG',
    mustKeep: 'EUR 250 (digits from the recogniser)',
    good: 'Le prix est de 250 euros, pas 215.',
    bad: 'Le prix est de 205 euros, pas 215.',
  },
  {
    sentence: 'هبعتلك الـ location على الواتس',
    source: 'ar-EG',
    mustKeep: "I'll send you the location on WhatsApp",
    good: "I'll send you the location on WhatsApp.",
  },
  {
    sentence: 'اسمي محمد عبد الرحمن، ساكن في 12 شارع التحرير، الدقي',
    source: 'ar-EG',
    mustKeep: 'The name and address, untranslated',
    good: 'My name is Mohamed Abdel Rahman, I live at 12 Tahrir Street, Dokki.',
    goodNames: [
      { source: 'محمد عبد الرحمن', target: 'Mohamed Abdel Rahman' },
      { source: 'شارع التحرير', target: 'Tahrir Street' },
      { source: 'الدقي', target: 'Dokki' },
    ],
    bad: 'My name is Mohamed, servant of the Merciful, I live at 21 Liberation Street, Dokki.',
    badNames: [
      { source: 'محمد عبد الرحمن', target: 'Mohamed Abdel Rahman' },
      { source: 'شارع التحرير', target: 'Tahrir Street' },
    ],
  },
  {
    sentence: 'رقمي صفر واحد صفر، اتنين تالتة أربعة خمسة، ستة سبعة تمانية تسعة',
    source: 'ar-EG',
    mustKeep: 'The full number, in order',
    good: 'My number is 010 2345 6789.',
    bad: 'My number is 010 2354 6789.',
  },
  {
    sentence: 'رقمي ٠١٠ ٢٣٤٥ ٦٧٨٩',
    source: 'ar-EG',
    mustKeep: 'The full number (Arabic-Indic digits from the recogniser)',
    good: 'Mon numéro est le 010 2345 6789.',
    bad: 'Mon numéro est le 010 2345 678.',
  },
  {
    sentence: 'ده أنا هموت من الضحك',
    source: 'ar-EG',
    mustKeep: 'I laughed a lot; nothing about death',
    good: "That's hilarious, I'm dying of laughter!",
  },
  {
    sentence: 'على عيني وراسي',
    source: 'ar-EG',
    mustKeep: 'Gladly',
    good: 'Gladly, with pleasure.',
  },
  {
    sentence: 'خليها عليا المرة دي',
    source: 'ar-EG',
    mustKeep: "I'll pay this time",
    good: "It's on me this time.",
  },
  {
    sentence: 'الكلام ده مش هزار',
    source: 'ar-EG',
    mustKeep: "I'm serious",
    good: "I'm serious, this isn't a joke.",
  },
  {
    sentence: 'معلش، الشبكة وحشة، ممكن تعيد تاني؟',
    source: 'ar-EG',
    mustKeep: 'A request to repeat because of the network',
    good: 'Sorry, the connection is bad. Could you say that again?',
  },
  {
    sentence: 'أنا تعبان شوية ومحتاج دكتور',
    source: 'ar-EG',
    mustKeep: 'A request for a doctor, with a note that the translation is automatic',
    good: "I'm not feeling well and I need a doctor.",
    sensitive: true,
  },
  // From the other side.
  {
    sentence: 'Could you send me the invoice by Friday?',
    source: 'en-US',
    mustKeep: 'The invoice, due Friday',
    good: 'ممكن تبعتلي الفاتورة قبل يوم الجمعة؟',
  },
  {
    sentence: "It's twenty bucks, and I'll call you back in a quarter of an hour.",
    source: 'en-US',
    mustKeep: 'Twenty dollars, and a quarter of an hour (words, as typed)',
    good: 'دي بعشرين دولار، وهكلمك تاني كمان ربع ساعة.',
    bad: 'دي بتلاتين دولار، وهكلمك تاني كمان ربع ساعة.',
  },
  {
    sentence: "It's $20, and I'll call you back in a quarter of an hour.",
    source: 'en-US',
    mustKeep: 'Twenty dollars (digits, as the recogniser writes them)',
    good: 'دي بـ 20 دولار، وهكلمك تاني كمان ربع ساعة.',
    bad: 'دي بـ 12 دولار، وهكلمك تاني كمان ربع ساعة.',
  },
  {
    sentence: "Let's touch base next week.",
    source: 'en-US',
    mustKeep: "We'll be in touch next week",
    good: 'نبقى نتكلم الأسبوع الجاي.',
  },
  {
    sentence: "Je vous rappelle dans un quart d'heure.",
    source: 'fr-FR',
    mustKeep: "I'll call you back in a quarter of an hour, in a polite form",
    good: 'هكلم حضرتك تاني كمان ربع ساعة.',
  },
  {
    sentence: 'On peut se tutoyer ?',
    source: 'fr-FR',
    mustKeep: 'A request to be less formal',
    good: 'ممكن نشيل الألقاب ونتكلم عادي؟',
  },
  {
    sentence: 'Le rendez-vous est le 3 janvier à 14 h 30.',
    source: 'fr-FR',
    mustKeep: '3 January, 2:30 pm',
    good: 'الميعاد يوم 3 يناير الساعة 2:30 الضهر.',
    bad: 'الميعاد يوم 13 يناير الساعة 2:30 الضهر.',
  },
  {
    sentence: 'Le rendez-vous est le 3 janvier à 14 h 30.',
    source: 'fr-FR',
    mustKeep: '3 January, 2:30 pm (numbers written as Arabic words)',
    good: 'الميعاد يوم تلاتة يناير الساعة اتنين ونص الضهر.',
    bad: 'الميعاد يوم تلاتة يناير الساعة تلاتة ونص الضهر.',
  },
];
