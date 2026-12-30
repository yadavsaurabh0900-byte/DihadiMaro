export type Locale = 'en' | 'hi';

export interface Translations {
  brandName: string;
  tagline: string;
  valueProp: string;
  loginRegister: string;
  continueBtn: string;
  back: string;
  save: string;
  cancel: string;
  retry: string;
  close: string;
  loading: string;

  // Onboarding & Role (Contractor merged into Hirer!)
  chooseRoleTitle: string;
  chooseRoleSubtitle: string;
  roleMajdoorTitle: string;
  roleMajdoorDesc: string;
  roleHirerTitle: string;
  roleHirerDesc: string;
  majdoorBadge: string;
  hirerBadge: string;
  contractorBadge: string;

  // Auth / OTP (Email + Google)
  phoneVerifyTitle: string;
  phoneOrEmailLabel: string;
  phoneOrEmailPlaceholder: string;
  continueGoogle: string;
  fetchSimBtn: string;
  fetchAreaGpsBtn: string;
  sendOtp: string;
  otpLabel: string;
  verifyOtp: string;
  resendIn: string;
  resendOtp: string;
  changeNumber: string;
  devOtpHint: string;
  yourNameLabel: string;
  workingAreaLabel: string;

  // Navigation & Brand Vocabulary
  dihadiDhundho: string;
  dihadiDhundhoSub: string;
  filterNearby: string;
  filterHighToLow: string;
  kaamDalo: string;
  kaamDaloSub: string;
  dihadiGraph: string;
  rozKiMazdoori: string;
  rozKiMazdooriHelper: string;
  bhaavLagao: string;
  bhaavLagaoHelper: string;
  kaamKiRating: string;
  pehchanTab: string;
  profileTab: string;

  // Actions
  accept: string;
  notInterested: string;
  applyNow: string;
  withdraw: string;
  sendOffer: string;
  confirmTerms: string;
  markComplete: string;
  rateWorker: string;
  shareJob: string;
  report: string;
  discussOnCall: string;
  negotiateOffer: string;

  // Group / Friends along
  bringingFriendsLabel: string;
  justMe: string;
  bringingGroupNote: string;

  // Kaam Dalo form (NO * and NO numbering!)
  workTitleLabel: string;
  workTitlePlaceholder: string;
  workDescLabel: string;
  workDescPlaceholder: string;
  speakDescBtn: string;
  listeningBtn: string;
  photosLabel: string;
  addPhoto: string;
  workersReqLabel: string;
  durationLabel: string;
  preferredWorkerLabel: string;
  workLocationLabel: string;
  fetchGpsBtn: string;
  fetchingGpsBtn: string;
  gpsFetchedBtn: string;
  publicAreaPlaceholder: string;
  exactAddressPlaceholder: string;
  publishJobBtn: string;
  publishingBtn: string;

  // Dihadi Graph & Reviews
  overallRating: string;
  worksDone: string;
  activeWorks: string;
  totalEarnings: string;
  recentReviewsTitle: string;
  workersAndStatus: string;
  postedJobs: string;
  applicationsBtn: string;
  workSyncTitle: string;
  workSyncConfirmed: string;
  workSyncStarted: string;
  workSyncCompleted: string;

  // Pehchan / Profile
  editName: string;
  contactLabel: string;
  verifyEmailLabel: string;
  languageLabel: string;
  switchLangBtn: string;
  supportBtn: string;
  logoutBtn: string;
  uploadPhotoHint: string;

  // Status Labels
  statusPending: string;
  statusAwaitingConfirm: string;
  statusConfirmed: string;
  statusCompleted: string;
  statusCancelled: string;
  statusRejected: string;
  statusWithdrawn: string;
  statusExpired: string;
  statusOpen: string;
  statusPaused: string;
  statusFilled: string;
  statusClosed: string;

  // Direct pay & Safety
  directPayNotice: string;
  phoneVerifiedNote: string;
  locationPrivacyPre: string;
  locationPermissionTitle: string;
  locationPermissionDesc: string;
  allowLocation: string;
  useManualArea: string;
  safetyBanner: string;
  newWorker: string;
  newHirer: string;

  // Extras
  extraChai: string;
  extraLunch: string;
  extraWater: string;
  extraTransport: string;
  extraVimal: string;
  extraCigarette: string;

  // Empty states
  noJobsTitle: string;
  noJobsDesc: string;
  noWorkTitle: string;
  noWorkDesc: string;
  noAppsTitle: string;
  noAppsDesc: string;
  notificationsTitle: string;
  noNotifications: string;
}

export const STRINGS: Record<Locale, Translations> = {
  en: {
    brandName: 'DihadiMaro',
    tagline: 'Har Ghar Dihadi Jeb Mai Gandhi',
    valueProp:
      'Connect directly with nearby daily-wage work. Clear Roz Ki Mazdoori, fair terms, and no commission.',
    loginRegister: 'Login / Register',
    continueBtn: 'Continue',
    back: 'Back',
    save: 'Save',
    cancel: 'Cancel',
    retry: 'Try again',
    close: 'Close',
    loading: 'Loading...',

    chooseRoleTitle: 'How will you use DihadiMaro?',
    chooseRoleSubtitle: 'Choose one option to continue.',
    roleMajdoorTitle: 'Register as a Majdoor',
    roleMajdoorDesc: 'Find nearby daily-wage work with clear pay and duration.',
    roleHirerTitle: 'Register as a Hirer',
    roleHirerDesc: 'Post work requirements for 1 or many workers and hire directly.',
    majdoorBadge: 'Majdoor',
    hirerBadge: 'Hirer',
    contractorBadge: 'Contractor',

    phoneVerifyTitle: 'Verify your Email',
    phoneOrEmailLabel: 'Email Address',
    phoneOrEmailPlaceholder: 'name@gmail.com',
    continueGoogle: 'Continue with Google',
    fetchSimBtn: 'Fetch SIM / Contact',
    fetchAreaGpsBtn: 'Fetch GPS',
    sendOtp: 'Send OTP',
    otpLabel: 'Enter 6-digit OTP',
    verifyOtp: 'Verify & Continue',
    resendIn: 'Resend in',
    resendOtp: 'Resend OTP',
    changeNumber: 'Change email',
    devOtpHint: 'Dev test OTP',
    yourNameLabel: 'Your Name',
    workingAreaLabel: 'Working Area / Locality',

    dihadiDhundho: 'Dihadi Dhundho',
    dihadiDhundhoSub: 'Nearby daily-wage jobs',
    filterNearby: 'Nearby Area',
    filterHighToLow: 'Dihadi: High to Low',
    kaamDalo: 'Kaam Dalo',
    kaamDaloSub: 'Post work in seconds',
    dihadiGraph: 'Dihadi Graph',
    rozKiMazdoori: 'Roz Ki Mazdoori',
    rozKiMazdooriHelper: 'Per worker, per day',
    bhaavLagao: 'Bhaav Lagao',
    bhaavLagaoHelper: 'Request a higher daily wage or extras',
    kaamKiRating: 'Kaam Ki Rating',
    pehchanTab: 'Pehchan',
    profileTab: 'Profile',

    accept: 'Accept',
    notInterested: 'Not Interested',
    applyNow: 'Accept Job',
    withdraw: 'Withdraw',
    sendOffer: 'Send Offer',
    confirmTerms: 'Confirm Final Terms',
    markComplete: 'Mark Complete',
    rateWorker: 'Rate Worker',
    shareJob: 'Share Job',
    report: 'Report',
    discussOnCall: 'Discuss on Call',
    negotiateOffer: 'Counter-Offer',

    bringingFriendsLabel: 'How many workers? (You + friends)',
    justMe: 'Just me (1)',
    bringingGroupNote: 'Bringing friends along? Let the hirer know total workers.',

    workTitleLabel: 'Work Title',
    workTitlePlaceholder: 'e.g. House painting work',
    workDescLabel: 'Work Description',
    workDescPlaceholder: 'Explain the task, timings, and expectations...',
    speakDescBtn: 'Speak Description',
    listeningBtn: 'Listening...',
    photosLabel: 'Worksite Photos (optional, tap to preview)',
    addPhoto: 'Add Photo',
    workersReqLabel: 'Workers Required',
    durationLabel: 'Duration',
    preferredWorkerLabel: 'Preferred Worker (optional)',
    workLocationLabel: 'Work Location',
    fetchGpsBtn: 'Fetch via Phone GPS',
    fetchingGpsBtn: 'Fetching GPS...',
    gpsFetchedBtn: 'GPS Fetched ✓',
    publicAreaPlaceholder: 'Public area (e.g. Sector 22, Noida)',
    exactAddressPlaceholder: 'Exact address (shared only after confirmation)',
    publishJobBtn: 'Publish Job',
    publishingBtn: 'Publishing...',

    overallRating: 'Overall Rating',
    worksDone: 'Works Done',
    activeWorks: 'Active',
    totalEarnings: 'Total Earnings',
    recentReviewsTitle: 'Recent Reviews',
    workersAndStatus: 'Workers & Status',
    postedJobs: 'Posted Jobs',
    applicationsBtn: 'Applications',
    workSyncTitle: 'Live Work Sync',
    workSyncConfirmed: 'Confirmed',
    workSyncStarted: 'Work Started',
    workSyncCompleted: 'Work Completed',

    editName: 'Edit Name',
    contactLabel: 'Contact',
    verifyEmailLabel: 'Email (for security & updates)',
    languageLabel: 'Language',
    switchLangBtn: 'हिन्दी में बदलें',
    supportBtn: 'Support / Raise a Complaint',
    logoutBtn: 'Log Out',
    uploadPhotoHint: 'Tap photo box to upload your picture',

    statusPending: 'Jawab Ka Intezaar',
    statusAwaitingConfirm: 'Confirm Terms',
    statusConfirmed: 'Confirmed',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    statusRejected: 'Not Selected',
    statusWithdrawn: 'Withdrawn',
    statusExpired: 'Expired',
    statusOpen: 'Open',
    statusPaused: 'Paused',
    statusFilled: 'Filled',
    statusClosed: 'Closed',

    directPayNotice:
      'Direct payment between hirer and worker. DihadiMaro does not collect, hold, or deduct wages.',
    phoneVerifiedNote: 'Phone verified (not government ID verification).',
    locationPrivacyPre: 'Exact address is shared only after a booking is confirmed.',
    locationPermissionTitle: 'Show work near you?',
    locationPermissionDesc:
      'Allow location only while using Dihadi Dhundho to sort nearby jobs. We never track you in the background.',
    allowLocation: 'Allow Location',
    useManualArea: 'Choose Area Manually',
    safetyBanner: 'Always agree on wage, timing, and work scope before travelling.',
    newWorker: 'New worker',
    newHirer: 'New hirer',

    extraChai: 'Chai',
    extraLunch: 'Lunch',
    extraWater: 'Drinking Water',
    extraTransport: 'Transport Allowance',
    extraVimal: 'Vimal',
    extraCigarette: 'Cigarette',

    noJobsTitle: 'No open jobs right now',
    noJobsDesc: 'Try widening your area or refresh in a little while.',
    noWorkTitle: 'Nothing here yet',
    noWorkDesc: 'Jobs you apply to, confirm, or post will appear right here.',
    noAppsTitle: 'No applications yet',
    noAppsDesc: 'Workers near this site will see your listing and apply.',
    notificationsTitle: 'Notifications',
    noNotifications: 'No notifications yet.',
  },
  hi: {
    brandName: 'दिहाड़ी मारो',
    tagline: 'Har Ghar Dihadi Jeb Mai Gandhi',
    valueProp:
      'आस-पास का रोज़ाना काम सीधे खोजें। साफ रोज़ की मज़दूरी, सही जानकारी, और कोई कमीशन नहीं।',
    loginRegister: 'लॉगिन / रजिस्टर',
    continueBtn: 'आगे बढ़ें',
    back: 'पीछे',
    save: 'सेव करें',
    cancel: 'रद्द करें',
    retry: 'फिर कोशिश करें',
    close: 'बंद करें',
    loading: 'लोड हो रहा है...',

    chooseRoleTitle: 'आप दिहाड़ी मारो कैसे इस्तेमाल करेंगे?',
    chooseRoleSubtitle: 'आगे बढ़ने के लिए एक विकल्प चुनें।',
    roleMajdoorTitle: 'मज़दूर के रूप में जुड़ें',
    roleMajdoorDesc: 'साफ मज़दूरी और समय के साथ पास का रोज़ का काम खोजें।',
    roleHirerTitle: 'काम देने वाले (हायरर) बनें',
    roleHirerDesc: '1 या ज़्यादा मज़दूरों के लिए काम डालें और सीधे पक्का करें।',
    majdoorBadge: 'मज़दूर',
    hirerBadge: 'हायरर',
    contractorBadge: 'ठेकेदार',

    phoneVerifyTitle: 'अपना ईमेल वेरिफाई करें',
    phoneOrEmailLabel: 'ईमेल पता',
    phoneOrEmailPlaceholder: 'name@gmail.com',
    continueGoogle: 'Google से आगे बढ़ें',
    fetchSimBtn: 'SIM / नंबर चुनें',
    fetchAreaGpsBtn: 'GPS से लें',
    sendOtp: 'OTP भेजें',
    otpLabel: '6 अंकों का OTP दर्ज करें',
    verifyOtp: 'वेरिफाई करें',
    resendIn: 'दोबारा भेजें',
    resendOtp: 'OTP दोबारा भेजें',
    changeNumber: 'ईमेल बदलें',
    devOtpHint: 'टेस्ट OTP (डेव मोड)',
    yourNameLabel: 'आपका नाम',
    workingAreaLabel: 'आपका इलाका / शहर',

    dihadiDhundho: 'दिहाड़ी ढूँढो',
    dihadiDhundhoSub: 'पास का रोज़ाना काम',
    filterNearby: 'पास का इलाका',
    filterHighToLow: 'ज़्यादा दिहाड़ी पहले',
    kaamDalo: 'काम डालो',
    kaamDaloSub: 'सेकंडों में काम पोस्ट करें',
    dihadiGraph: 'दिहाड़ी ग्राफ',
    rozKiMazdoori: 'रोज़ की मज़दूरी',
    rozKiMazdooriHelper: 'प्रति मज़दूर, प्रति दिन',
    bhaavLagao: 'भाव लगाओ',
    bhaavLagaoHelper: 'थोड़ी अधिक मज़दूरी या सुविधा का अनुरोध करें',
    kaamKiRating: 'काम की रेटिंग',
    pehchanTab: 'पहचान',
    profileTab: 'प्रोफ़ाइल',

    accept: 'स्वीकार करें',
    notInterested: 'रुचि नहीं',
    applyNow: 'काम स्वीकार करें',
    withdraw: 'वापस लें',
    sendOffer: 'ऑफ़र भेजें',
    confirmTerms: 'अंतिम शर्तें पक्की करें',
    markComplete: 'काम पूरा हुआ',
    rateWorker: 'मज़दूर को रेट करें',
    shareJob: 'शेयर करें',
    report: 'रिपोर्ट',
    discussOnCall: 'कॉल पर बात करें',
    negotiateOffer: 'जवाबी ऑफ़र भेजें',

    bringingFriendsLabel: 'कितने मज़दूर? (आप + दोस्त)',
    justMe: 'सिर्फ़ मैं (1)',
    bringingGroupNote: 'साथ में दोस्त ला रहे हैं? कुल मज़दूरों की संख्या चुनें।',

    workTitleLabel: 'काम का नाम',
    workTitlePlaceholder: 'जैसे: घर की पुताई का काम',
    workDescLabel: 'काम का विवरण',
    workDescPlaceholder: 'काम, समय और ज़रूरी बातें लिखें या बोलकर डालें...',
    speakDescBtn: 'बोलकर लिखें',
    listeningBtn: 'सुन रहे हैं...',
    photosLabel: 'काम की फ़ोटो (वैकल्पिक, देखने के लिए क्लिक करें)',
    addPhoto: 'फ़ोटो जोड़ें',
    workersReqLabel: 'कितने मज़दूर चाहिए',
    durationLabel: 'अवधि',
    preferredWorkerLabel: 'पसंदीदा मज़दूर (वैकल्पिक)',
    workLocationLabel: 'काम की जगह',
    fetchGpsBtn: 'फ़ोन GPS से लोकेशन लें',
    fetchingGpsBtn: 'GPS ले रहे हैं...',
    gpsFetchedBtn: 'GPS मिल गया ✓',
    publicAreaPlaceholder: 'सार्वजनिक इलाका (जैसे सेक्टर 22, नोएडा)',
    exactAddressPlaceholder: 'सही पता (केवल काम पक्का होने के बाद दिखेगा)',
    publishJobBtn: 'काम पोस्ट करें',
    publishingBtn: 'पोस्ट हो रहा है...',

    overallRating: 'कुल रेटिंग',
    worksDone: 'पूरे काम',
    activeWorks: 'चालू काम',
    totalEarnings: 'कुल कमाई',
    recentReviewsTitle: 'ताज़ा रिव्यू',
    workersAndStatus: 'मज़दूर और स्थिति',
    postedJobs: 'पोस्ट किए गए काम',
    applicationsBtn: 'आवेदन देखें',
    workSyncTitle: 'लाइव काम सिंक',
    workSyncConfirmed: 'पक्का हुआ',
    workSyncStarted: 'काम शुरू',
    workSyncCompleted: 'काम पूरा',

    editName: 'नाम बदलें',
    contactLabel: 'संपर्क',
    verifyEmailLabel: 'ईमेल (सुरक्षा व अपडेट के लिए)',
    languageLabel: 'भाषा',
    switchLangBtn: 'Switch to English',
    supportBtn: 'सहायता / शिकायत दर्ज करें',
    logoutBtn: 'लॉग आउट',
    uploadPhotoHint: 'अपनी फ़ोटो लगाने के लिए बॉक्स पर टैप करें',

    statusPending: 'जवाब का इंतज़ार',
    statusAwaitingConfirm: 'पक्का करना बाकी',
    statusConfirmed: 'पक्का (Confirmed)',
    statusCompleted: 'पूरा हुआ',
    statusCancelled: 'रद्द',
    statusRejected: 'नहीं चुना गया',
    statusWithdrawn: 'वापस लिया',
    statusExpired: 'समाप्त',
    statusOpen: 'खुला है',
    statusPaused: 'रुका हुआ',
    statusFilled: 'भर गया',
    statusClosed: 'बंद',

    directPayNotice:
      'मज़दूरी का लेन-देन सीधा हायरर और मज़दूर के बीच होता है। दिहाड़ी मारो पैसे नहीं काटता।',
    phoneVerifiedNote: 'फ़ोन नंबर वेरिफाइड है (यह सरकारी आईडी वेरिफिकेशन नहीं है)।',
    locationPrivacyPre: 'सही पता केवल काम पक्का होने के बाद दिखाया जाएगा।',
    locationPermissionTitle: 'पास का काम दिखाएँ?',
    locationPermissionDesc:
      'केवल दिहाड़ी ढूँढो खोलते समय लोकेशन अनुमति दें। बैकग्राउंड में कभी ट्रैक नहीं किया जाता।',
    allowLocation: 'लोकेशन अनुमति दें',
    useManualArea: 'इलाका खुद चुनें',
    safetyBanner: 'निकलने से पहले मज़दूरी, समय और काम साफ तय कर लें।',
    newWorker: 'नए मज़दूर',
    newHirer: 'नए हायरर',

    extraChai: 'चाय',
    extraLunch: 'दोपहर का खाना',
    extraWater: 'पीने का पानी',
    extraTransport: 'आने-जाने का किराया',
    extraVimal: 'विमल',
    extraCigarette: 'सिगरेट',

    noJobsTitle: 'अभी कोई खुला काम नहीं है',
    noJobsDesc: 'दूसरा इलाका चुनें या थोड़ी देर बाद फिर देखें।',
    noWorkTitle: 'अभी यहाँ कुछ नहीं है',
    noWorkDesc: 'आपके आवेदन, पक्के काम और पोस्ट किए गए काम यहाँ दिखेंगे।',
    noAppsTitle: 'अभी कोई आवेदन नहीं आया',
    noAppsDesc: 'आस-पास के मज़दूर आपका काम देखकर आवेदन करेंगे।',
    notificationsTitle: 'सूचनाएँ',
    noNotifications: 'अभी कोई सूचना नहीं है।',
  },
};

export function formatDuration(val: number, unit: 'HOURS' | 'DAYS' | 'WEEKS', locale: Locale = 'en'): string {
  if (locale === 'hi') {
    const hiMap: Record<string, string> = { HOURS: 'घंटे', DAYS: 'दिन', WEEKS: 'हफ़्ते' };
    return `${val} ${hiMap[unit] || 'दिन'}`;
  }
  const map: Record<string, [string, string]> = {
    HOURS: ['hour', 'hours'],
    DAYS: ['day', 'days'],
    WEEKS: ['week', 'weeks'],
  };
  const [s, p] = map[unit] || ['day', 'days'];
  return `${val} ${val === 1 ? s : p}`;
}
