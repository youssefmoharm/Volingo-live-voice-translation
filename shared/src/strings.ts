import type { Language } from './languages.ts';

// Short fixed texts, written once per language. ar-EG is Egyptian, not MSA.
// The Gulf, Levantine and Moroccan entries share one plain, widely understood
// Arabic text (they differ only in speech and voices), set with `ar()`.

/** The same Arabic text for the Gulf, Levantine and Moroccan dialects. */
function ar<T>(text: T): { 'ar-SA': T; 'ar-JO': T; 'ar-MA': T } {
  return { 'ar-SA': text, 'ar-JO': text, 'ar-MA': text };
}

export const PLEASE_REPEAT: Record<Language, string> = {
  'ar-EG': 'معلش، ممكن تعيد تاني؟ ما سمعتش كويس.',
  ...ar('عفوًا، ممكن تعيد مرة ثانية؟ ما سمعت كويس.'),
  'en-US': "Sorry, I didn't catch that. Could you please repeat?",
  'fr-FR': "Désolé, je n'ai pas bien compris. Pouvez-vous répéter ?",
};

export const AI_DISCLOSURE: Record<Language, string> = {
  'ar-EG': 'المكالمة دي بيترجمها ذكاء اصطناعي. لو مش موافق، تقدر ترفض وتقفل المكالمة.',
  ...ar('هذه المكالمة يترجمها ذكاء اصطناعي. إذا لم توافق، يمكنك الرفض وإنهاء المكالمة.'),
  'en-US': 'This call is translated by AI. If you do not agree, you can refuse and leave the call.',
  'fr-FR':
    "Cet appel est traduit par une intelligence artificielle. Si vous n'êtes pas d'accord, vous pouvez refuser et quitter l'appel.",
};

/** Face to face: one phone on the table, so there is no call to leave. */
export const FACE_TO_FACE_DISCLOSURE: Record<Language, string> = {
  'ar-EG': 'المحادثة دي بيترجمها ذكاء اصطناعي. لو مش موافق، دوس على ✕ عشان نوقف.',
  ...ar('هذه المحادثة يترجمها ذكاء اصطناعي. إذا لم توافق، اضغط على ✕ للإيقاف.'),
  'en-US': 'This conversation is translated by AI. If you do not agree, tap ✕ to stop.',
  'fr-FR':
    "Cette conversation est traduite par une intelligence artificielle. Si vous n'êtes pas d'accord, appuyez sur ✕ pour arrêter.",
};

/** Texts on the in-call cards, so each person sees only their own language. */
export const CALL_CARD_TEXT: Record<
  Language,
  {
    aiTranslation: string;
    accept: string;
    refuse: string;
    summaryTitle: string;
    summaryBody: string;
    agree: string;
    no: string;
    summaryWaiting: string;
    summaryDeclined: string;
    summaryOn: string;
    summaryOnBody: string;
    summarize: string;
    summaryWriting: string;
    summaryStop: string;
    summaryHeading: string;
    summaryEmpty: string;
    summaryFailed: string;
  }
> = {
  'ar-EG': {
    aiTranslation: 'ترجمة بالذكاء الاصطناعي',
    accept: 'موافق',
    refuse: 'رفض',
    summaryTitle: 'طلب ملخص للمكالمة',
    summaryBody:
      'الطرف التاني عايز ملخص للمكالمة. لو وافقت، الكلام اللي هتقولوه من دلوقتي هيتحفظ في الذاكرة لحد ما المكالمة تخلص، وكل واحد فيكم هياخد ملخص بلغته. مفيش حاجة بتتحفظ بعد المكالمة.',
    agree: 'موافق',
    no: 'لأ',
    summaryWaiting: 'مستنيين الطرف التاني يوافق على ملخص المكالمة…',
    summaryDeclined: 'الطرف التاني رفض الملخص. ما اتحفظش أي حاجة.',
    summaryOn: 'الملخص شغال.',
    summaryOnBody: 'انتو الاتنين وافقتوا. دوس "لخّص" قبل ما تقفل المكالمة.',
    summarize: 'لخّص',
    summaryWriting: 'بيكتب…',
    summaryStop: 'وقّف',
    summaryHeading: 'ملخص المكالمة',
    summaryEmpty: 'لسه محدش قال حاجة من ساعة ما وافقتوا.',
    summaryFailed: 'ماقدرناش نعمل الملخص. جرب تاني.',
  },
  ...ar({
    aiTranslation: 'ترجمة بالذكاء الاصطناعي',
    accept: 'موافق',
    refuse: 'رفض',
    summaryTitle: 'طلب ملخص للمكالمة',
    summaryBody:
      'الطرف الآخر يريد ملخصًا للمكالمة. إذا وافقت، يُحفظ ما تقولانه من الآن في الذاكرة حتى نهاية المكالمة، ويحصل كل منكما على ملخص بلغته. لا يُحفظ أي شيء بعد المكالمة.',
    agree: 'موافق',
    no: 'لا',
    summaryWaiting: 'بانتظار موافقة الطرف الآخر على ملخص المكالمة…',
    summaryDeclined: 'رفض الطرف الآخر الملخص. لم يُحفظ أي شيء.',
    summaryOn: 'الملخص يعمل.',
    summaryOnBody: 'وافق الطرفان. اضغط "لخّص" قبل إنهاء المكالمة.',
    summarize: 'لخّص',
    summaryWriting: 'جارٍ الكتابة…',
    summaryStop: 'إيقاف',
    summaryHeading: 'ملخص المكالمة',
    summaryEmpty: 'لم يُقل شيء منذ موافقتكما.',
    summaryFailed: 'تعذّر إعداد الملخص. حاول مرة أخرى.',
  }),
  'en-US': {
    aiTranslation: 'AI translation',
    accept: 'OK',
    refuse: 'Refuse',
    summaryTitle: 'Call summary request',
    summaryBody:
      'The other person would like a summary of this call. If you agree, what you both say from now on is kept in memory until the call ends, and each of you gets a summary in your own language. Nothing is saved after the call.',
    agree: 'Agree',
    no: 'No',
    summaryWaiting: 'Waiting for the other person to agree to a call summary…',
    summaryDeclined: 'The other person declined the summary. Nothing was kept.',
    summaryOn: 'Summary on.',
    summaryOnBody: 'Both agreed. Tap Summarize before you hang up.',
    summarize: 'Summarize',
    summaryWriting: 'Writing…',
    summaryStop: 'Stop',
    summaryHeading: 'Call summary',
    summaryEmpty: 'Nothing was said since you both agreed.',
    summaryFailed: 'The summary could not be made. Please try again.',
  },
  'fr-FR': {
    aiTranslation: 'Traduction par IA',
    accept: "D'accord",
    refuse: 'Refuser',
    summaryTitle: "Demande de résumé de l'appel",
    summaryBody:
      "L'autre personne souhaite un résumé de cet appel. Si vous acceptez, ce que vous dites tous les deux à partir de maintenant est gardé en mémoire jusqu'à la fin de l'appel, et chacun reçoit un résumé dans sa langue. Rien n'est conservé après l'appel.",
    agree: "J'accepte",
    no: 'Non',
    summaryWaiting: "En attente de l'accord de l'autre personne pour le résumé…",
    summaryDeclined: "L'autre personne a refusé le résumé. Rien n'a été gardé.",
    summaryOn: 'Résumé activé.',
    summaryOnBody: 'Vous avez tous les deux accepté. Appuyez sur Résumer avant de raccrocher.',
    summarize: 'Résumer',
    summaryWriting: 'Rédaction…',
    summaryStop: 'Arrêter',
    summaryHeading: "Résumé de l'appel",
    summaryEmpty: "Rien n'a été dit depuis votre accord.",
    summaryFailed: "Le résumé n'a pas pu être créé. Veuillez réessayer.",
  },
};

export const AUTOMATIC_TRANSLATION_NOTE: Record<Language, string> = {
  'ar-EG': 'تنبيه: الترجمة دي أوتوماتيك ومش بديل عن مترجم متخصص.',
  ...ar('تنبيه: هذه ترجمة آلية ولا تغني عن مترجم متخصص.'),
  'en-US':
    'Note: this is an automatic translation and does not replace a professional interpreter.',
  'fr-FR':
    'Remarque : cette traduction est automatique et ne remplace pas un interprète professionnel.',
};

export const NOT_FOR_EMERGENCIES =
  'VoLingo is a test prototype. Do not use it for emergency calls. It does not replace a professional interpreter for medical, legal, financial or administrative matters.';

/** Spoken before a held translation in audio-only mode (the listener cannot see the warning). */
export const HELD_SPOKEN_WARNING: Record<Language, string> = {
  'ar-EG': 'خلي بالك، الترجمة الجاية ممكن يكون فيها غلط في رقم أو اسم.',
  ...ar('انتبه، الترجمة التالية قد يكون فيها خطأ في رقم أو اسم.'),
  'en-US': 'Careful: the next translation may have a wrong number or name.',
  'fr-FR': 'Attention : la traduction suivante peut contenir un nombre ou un nom erroné.',
};

/** Said and shown at the start of an appointment-mode call. */
export const APPOINTMENT_WARNING: Record<Language, string> = {
  'ar-EG':
    'ده موعد طبي أو إداري. الترجمة أوتوماتيك وممكن تغلط: اتأكد من كل رقم وكل جرعة وكل تاريخ، ولو محتاج اطلب مترجم بشري.',
  ...ar(
    'هذا موعد طبي أو إداري. الترجمة آلية وقد تخطئ: تأكد من كل رقم وكل جرعة وكل تاريخ، واطلب مترجمًا بشريًا إذا احتجت.',
  ),
  'en-US':
    'This is a medical or administrative appointment. The translation is automatic and can make mistakes: check every number, dose and date, and ask for a human interpreter if you need one.',
  'fr-FR':
    'Ceci est un rendez-vous médical ou administratif. La traduction est automatique et peut se tromper : vérifiez chaque nombre, dose et date, et demandez un interprète humain si besoin.',
};

/** Quick replies for a customer-service agent, in the agent's own language. */
export const AGENT_QUICK_REPLIES: Record<Language, string[]> = {
  'fr-FR': [
    'Bonjour, comment puis-je vous aider ?',
    'Pouvez-vous me donner votre numéro de commande, s’il vous plaît ?',
    'Je vérifie, un instant s’il vous plaît.',
    'Merci pour votre patience.',
    'Je vous transfère à un collègue.',
    'Y a-t-il autre chose que je puisse faire pour vous ?',
  ],
  'en-US': [
    'Hello, how can I help you?',
    'Could you give me your order number, please?',
    'Let me check, one moment please.',
    'Thank you for your patience.',
    "I'm transferring you to a colleague.",
    'Is there anything else I can do for you?',
  ],
  'ar-EG': [
    'أهلا بحضرتك، أقدر أساعد حضرتك إزاي؟',
    'ممكن رقم الطلب لو سمحت؟',
    'ثواني هراجع لحضرتك.',
    'شكرا على صبر حضرتك.',
    'هحول حضرتك لزميلي.',
    'في أي حاجة تانية أقدر أساعد فيها؟',
  ],
  ...ar([
    'أهلًا بك، كيف أقدر أساعدك؟',
    'ممكن رقم الطلب من فضلك؟',
    'لحظة من فضلك، أتحقق لك.',
    'شكرًا على صبرك.',
    'سأحوّلك إلى زميلي.',
    'هل هناك أي شيء آخر أقدر أساعدك فيه؟',
  ]),
};
