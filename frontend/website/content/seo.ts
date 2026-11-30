/**
 * Data behind the state, city, board and solution pages.
 * To add a city: add one line to CITIES. Add a `note` with something true and
 * specific about serving schools there; only cities with a note are offered to
 * search engines (see INDEX_ALL_CITIES).
 */

/**
 * Search engines treat many near-identical city pages as "doorway pages" and can
 * demote the whole site. So a city page is indexed only once it has its own note.
 * Set to true to index every city page anyway.
 */
export const INDEX_ALL_CITIES = false;

export interface State { slug: string; name: string; ut?: boolean; languages: string[]; board?: string; devanagari?: boolean; note?: string }

/**
 * Like city pages, a state page is offered to search engines only once it has a
 * note: something true that no other state page says. Without one the pages read
 * almost the same, which search engines treat as doorway pages. Set to true to
 * index them all anyway.
 */
export const INDEX_ALL_STATES = false;

const s = (name: string, languages: string, board?: string, extra: Partial<State> = {}): State => ({
  slug: name.toLowerCase().replace(/&/g, 'and').replace(/[^a-z]+/g, '-').replace(/^-|-$/g, ''),
  name, languages: languages.split(', '), board, ...extra,
});

export const STATES: State[] = [
  s('Andhra Pradesh', 'Telugu', 'Board of Secondary Education, Andhra Pradesh'),
  s('Arunachal Pradesh', 'English'),
  s('Assam', 'Assamese, Bengali, Bodo', 'Assam State School Education Board'),
  s('Bihar', 'Hindi, Urdu', 'Bihar School Examination Board', { devanagari: true }),
  s('Chhattisgarh', 'Hindi, Chhattisgarhi', 'Chhattisgarh Board of Secondary Education', { devanagari: true }),
  s('Goa', 'Konkani, Marathi', 'Goa Board of Secondary and Higher Secondary Education', { devanagari: true }),
  s('Gujarat', 'Gujarati', 'Gujarat Secondary and Higher Secondary Education Board'),
  s('Haryana', 'Hindi', 'Board of School Education Haryana', { devanagari: true }),
  s('Himachal Pradesh', 'Hindi', 'Himachal Pradesh Board of School Education', { devanagari: true }),
  s('Jharkhand', 'Hindi', 'Jharkhand Academic Council', { devanagari: true }),
  s('Karnataka', 'Kannada', 'Karnataka School Examination and Assessment Board'),
  s('Kerala', 'Malayalam', 'Kerala Board of Public Examinations'),
  s('Madhya Pradesh', 'Hindi', 'Madhya Pradesh Board of Secondary Education', { devanagari: true }),
  s('Maharashtra', 'Marathi', 'Maharashtra State Board of Secondary and Higher Secondary Education', { devanagari: true }),
  s('Manipur', 'Meitei (Manipuri)', 'Board of Secondary Education, Manipur'),
  s('Meghalaya', 'English, Khasi, Garo', 'Meghalaya Board of School Education'),
  s('Mizoram', 'Mizo, English', 'Mizoram Board of School Education'),
  s('Nagaland', 'English', 'Nagaland Board of School Education'),
  s('Odisha', 'Odia', 'Board of Secondary Education, Odisha'),
  s('Punjab', 'Punjabi', 'Punjab School Education Board'),
  s('Rajasthan', 'Hindi', 'Board of Secondary Education, Rajasthan', { devanagari: true }),
  s('Sikkim', 'Nepali, English'),
  s('Tamil Nadu', 'Tamil', 'Tamil Nadu State Board'),
  s('Telangana', 'Telugu, Urdu', 'Board of Secondary Education, Telangana'),
  s('Tripura', 'Bengali, Kokborok', 'Tripura Board of Secondary Education'),
  s('Uttar Pradesh', 'Hindi, Urdu', 'Uttar Pradesh Madhyamik Shiksha Parishad (UP Board)', { devanagari: true, note: 'Ethersoftex has offices in Varanasi and on Deva Road, Lucknow, so schools in Uttar Pradesh can ask for a demo or staff training in person.' }),
  s('Uttarakhand', 'Hindi', 'Uttarakhand Board of School Education', { devanagari: true }),
  s('West Bengal', 'Bengali', 'West Bengal Board of Secondary Education'),
  s('Andaman and Nicobar Islands', 'Hindi, English', undefined, { ut: true }),
  s('Chandigarh', 'Hindi, Punjabi, English', undefined, { ut: true }),
  s('Dadra and Nagar Haveli and Daman and Diu', 'Gujarati, Hindi', undefined, { ut: true }),
  s('Delhi', 'Hindi, English', undefined, { ut: true, devanagari: true }),
  s('Jammu and Kashmir', 'Urdu, Kashmiri, Dogri, Hindi', 'Jammu and Kashmir Board of School Education', { ut: true }),
  s('Ladakh', 'Ladakhi, Hindi, English', undefined, { ut: true }),
  s('Lakshadweep', 'Malayalam, English', undefined, { ut: true }),
  s('Puducherry', 'Tamil, English', undefined, { ut: true }),
];

export interface City { slug: string; name: string; state: string; note?: string }

/** "State: city, city" keeps the list easy to read and edit. */
const CITY_LIST: [string, string][] = [
  ['Uttar Pradesh', 'Lucknow, Kanpur, Ghaziabad, Agra, Varanasi, Meerut, Prayagraj, Bareilly, Aligarh, Moradabad, Saharanpur, Gorakhpur, Noida, Firozabad, Jhansi, Mathura, Ayodhya'],
  ['Maharashtra', 'Mumbai, Pune, Nagpur, Thane, Nashik, Navi Mumbai, Solapur, Amravati, Kolhapur, Chhatrapati Sambhajinagar, Sangli, Akola'],
  ['Gujarat', 'Ahmedabad, Surat, Vadodara, Rajkot, Bhavnagar, Jamnagar, Gandhinagar'],
  ['Rajasthan', 'Jaipur, Jodhpur, Kota, Bikaner, Ajmer, Udaipur, Bhilwara, Alwar'],
  ['Madhya Pradesh', 'Indore, Bhopal, Jabalpur, Gwalior, Ujjain, Sagar, Rewa'],
  ['Bihar', 'Patna, Gaya, Bhagalpur, Muzaffarpur, Darbhanga, Purnia'],
  ['West Bengal', 'Kolkata, Howrah, Durgapur, Asansol, Siliguri'],
  ['Karnataka', 'Bengaluru, Mysuru, Hubballi, Mangaluru, Belagavi, Kalaburagi'],
  ['Tamil Nadu', 'Chennai, Coimbatore, Madurai, Tiruchirappalli, Salem, Tirunelveli'],
  ['Telangana', 'Hyderabad, Warangal, Nizamabad'],
  ['Andhra Pradesh', 'Visakhapatnam, Vijayawada, Guntur, Nellore, Tirupati'],
  ['Kerala', 'Kochi, Thiruvananthapuram, Kozhikode, Thrissur'],
  ['Haryana', 'Faridabad, Gurugram, Panipat, Rohtak, Hisar'],
  ['Punjab', 'Ludhiana, Amritsar, Jalandhar, Patiala'],
  ['Jharkhand', 'Ranchi, Jamshedpur, Dhanbad'],
  ['Chhattisgarh', 'Raipur, Bhilai, Bilaspur'],
  ['Odisha', 'Bhubaneswar, Cuttack, Rourkela'],
  ['Uttarakhand', 'Dehradun, Haridwar'],
  ['Assam', 'Guwahati, Dibrugarh'],
  ['Delhi', 'New Delhi'],
  ['Jammu and Kashmir', 'Srinagar, Jammu'],
  ['Chandigarh', 'Chandigarh'],
];

/** Notes for cities where something specific and true can be said. */
const NOTES: Record<string, string> = {
  Varanasi: 'Ethersoftex has an office in Varanasi, so a demo or training session can be arranged in person.',
  Lucknow: 'Ethersoftex has an office on Deva Road, Lucknow, so a demo or training session can be arranged in person.',
};

export const CITIES: City[] = CITY_LIST.flatMap(([stateName, names]) => {
  const state = STATES.find((x) => x.name === stateName)!;
  return names.split(', ').map((name) => ({ slug: name.toLowerCase().replace(/[^a-z]+/g, '-'), name, state: state.slug, note: NOTES[name] }));
});

export const POPULAR_CITIES = ['lucknow', 'varanasi', 'kanpur', 'prayagraj', 'patna', 'jaipur', 'indore', 'bhopal', 'delhi', 'pune', 'nagpur', 'ahmedabad']
  .map((slug) => CITIES.find((c) => c.slug === (slug === 'delhi' ? 'new-delhi' : slug))!).filter(Boolean);

export const cityIndexable = (c: City) => INDEX_ALL_CITIES || !!c.note;
export const stateIndexable = (s: State) => INDEX_ALL_STATES || !!s.note;
export const stateOf = (slug: string) => STATES.find((x) => x.slug === slug)!;

export interface Topic { slug: string; name: string; title: string; description: string; intro: string; points: [string, string][]; faq: { q: string; a: string }[] }

const report = 'VidyaOS prints its own report card layout. It is not an official board format; check your board’s current rules for what a report card must contain.';

export const BOARDS: Topic[] = [
  { slug: 'cbse', name: 'CBSE', title: 'School software for CBSE schools', description: 'How VidyaOS suits CBSE schools: grade table from A1 to E, exams, report cards, attendance, fees and a parent app.',
    intro: 'VidyaOS suits CBSE schools with a built-in grade table from A1 to E, which a school can keep or replace. Attendance, fees, circulars and the parent app work the same for every board.',
    points: [['Grading', 'The A1–E grade table is the default; pass mark 33% unless you change it.'], ['Exams', 'Subjects and maximum marks per class; teachers enter marks; you publish when ready.'], ['Report cards', 'Printable A4 report cards with attendance, grade scale and signature lines.']],
    faq: [{ q: 'Is the CBSE grade table built in?', a: 'Yes, as the default. You can switch to your own table or show marks only.' }, { q: 'Are report cards in an official CBSE format?', a: report }] },
  { slug: 'icse', name: 'ICSE (CISCE)', title: 'School software for ICSE schools', description: 'VidyaOS for CISCE (ICSE/ISC) schools: your own grade table or marks only, exams, report cards, attendance, fees and parent app.',
    intro: 'CISCE schools can use their own grade table or show marks only in VidyaOS, instead of the CBSE-style default.',
    points: [['Your grade table', 'Name your grades and the percentage where each begins.'], ['Marks only', 'Show marks and percentage without grades.'], ['Everyday work', 'Attendance, fees, homework, timetable and parent messages.']],
    faq: [{ q: 'Can we use our own grades?', a: 'Yes. Set a custom table in the exam settings before publishing results.' }, { q: 'Is there an official ICSE report format?', a: report }] },
  { slug: 'up-board', name: 'UP Board', title: 'School software for UP Board schools', description: 'VidyaOS for Uttar Pradesh Board schools: marks or custom grades, Hindi text in receipts and report cards, offline attendance and fee management.',
    intro: 'For UP Board schools, VidyaOS can record marks without grades or with your own table, and prints Hindi names and text in receipts and report cards. Attendance can be marked without internet.',
    points: [['Hindi in PDFs', 'Devanagari names and text print on receipts, invoices and report cards.'], ['Offline attendance', 'Useful where the network is unreliable.'], ['Fee records', 'Class-wise fees, late fee rules and defaulter reports.']],
    faq: [{ q: 'Can student names be in Hindi?', a: 'Yes. Hindi text is saved, shown and printed. The app’s menus are in English.' }, { q: 'Are report cards in the UP Board format?', a: report }] },
  { slug: 'maharashtra-board', name: 'Maharashtra State Board', title: 'School software for Maharashtra Board schools', description: 'VidyaOS for Maharashtra State Board schools: custom grades, Marathi (Devanagari) text in PDFs, attendance, fees and parent app.',
    intro: 'Maharashtra Board schools can set their own grade table in VidyaOS. Marathi uses Devanagari script, which prints on receipts and report cards.',
    points: [['Marathi text', 'Devanagari names and text print in PDFs.'], ['Custom grading', 'Set the grades your school uses.'], ['Parents', 'Attendance alerts, fee dues and circulars on the phone.']],
    faq: [{ q: 'Is the app available in Marathi?', a: 'Not yet. Menus are in English; names, circulars and messages can be typed in Marathi.' }, { q: 'Is this an official board report format?', a: report }] },
  { slug: 'rbse', name: 'Rajasthan Board (RBSE)', title: 'School software for RBSE schools', description: 'VidyaOS for Rajasthan Board schools: marks or custom grades, Hindi in PDFs, offline attendance, fees and parent app.',
    intro: 'RBSE schools can use marks only or their own grades in VidyaOS, with Hindi text in printed documents and attendance that works offline.',
    points: [['Hindi in PDFs', 'Names and text print in Devanagari.'], ['Marks or grades', 'Choose what the report card shows.'], ['Fees', 'Invoices, receipts, reminders and late fees.']],
    faq: [{ q: 'Can we hide grades?', a: 'Yes, choose marks only.' }, { q: 'Is this the official RBSE format?', a: report }] },
  { slug: 'mp-board', name: 'MP Board', title: 'School software for MP Board schools', description: 'VidyaOS for Madhya Pradesh Board schools: custom grading, Hindi text in PDFs, offline attendance, fee management and parent app.',
    intro: 'MP Board schools can define their own grading in VidyaOS and print Hindi text on receipts and report cards.',
    points: [['Your grading', 'Custom table or marks only.'], ['Offline first', 'Attendance saved on the phone and synced later.'], ['Reports', 'Attendance, collections and defaulters, exportable to Excel and PDF.']],
    faq: [{ q: 'Does attendance work without network?', a: 'Yes, it is sent automatically when the connection returns.' }, { q: 'Is this the official MP Board format?', a: report }] },
  { slug: 'bihar-board', name: 'Bihar Board', title: 'School software for Bihar Board schools', description: 'VidyaOS for Bihar School Examination Board schools: marks or custom grades, Hindi in PDFs, offline attendance, fees and parent OTP sign-in.',
    intro: 'Bihar Board schools can record marks in VidyaOS as they are, mark attendance with a weak network, and let parents sign in with just a mobile OTP.',
    points: [['Parent sign-in', 'A one-time code on the mobile; no password.'], ['Offline attendance', 'Syncs when internet returns.'], ['Hindi', 'Names and text print on documents.']],
    faq: [{ q: 'Do parents need email?', a: 'No. A mobile number is enough.' }, { q: 'Is this the official board format?', a: report }] },
  { slug: 'state-board', name: 'State boards', title: 'School software for state board schools in India', description: 'VidyaOS for state board schools: set your own grades, attendance, fees with online payment, circulars and a parent app.',
    intro: 'VidyaOS is not tied to one board. A state board school sets its own grade table or shows marks only, and its own fee and attendance rules.',
    points: [['Your rules', 'Late fee, grace days, attendance edit window and more.'], ['Your grades', 'Custom table or marks only.'], ['Language', 'Menus are in English. PDFs print English and Devanagari; other scripts are not supported in PDFs yet.']],
    faq: [{ q: 'Do PDFs print our state language?', a: 'English and Devanagari (Hindi, Marathi) print today. Other Indian scripts show on screen but are not yet supported in PDFs.' }, { q: 'Can the school change the grading later?', a: 'Yes. Results already published keep the table they were published with.' }] },
];

export const SOLUTIONS: Topic[] = [
  { slug: 'fee-management', name: 'Fee management', title: 'Fee management software for schools', description: 'Fee heads, class-wise structure, invoices, counter and online payment, receipts, late fees, reminders and defaulter reports.',
    intro: 'VidyaOS handles school fees from the fee structure to the receipt: invoices per period, payments at the counter or online, automatic late fees and a list of who still owes.',
    points: [['Set up once', 'Monthly, quarterly, annual and one-time heads, class-wise.'], ['Collect', 'Cash, UPI, card, cheque, bank transfer, or online by parents through Razorpay or Cashfree.'], ['Follow up', 'Reminders before the due date, late fee after it, defaulter report.']],
    faq: [{ q: 'Are part payments possible?', a: 'Yes, if your school allows them in Settings.' }, { q: 'Can we give concessions?', a: 'Yes, per invoice, with a reason that is recorded.' }, { q: 'Do receipts print?', a: 'Yes, as PDF receipts with the amount in words.' }] },
  { slug: 'attendance-app', name: 'Attendance app', title: 'Offline student attendance app for schools', description: 'Mark class attendance in seconds, even without internet; parents are alerted to absences; calendar and low-attendance alerts.',
    intro: 'Teachers mark a class on their phone in seconds, with or without internet. Parents of absent children are told, and the school sees who needs follow-up.',
    points: [['Fast', 'Mark all present, then change the few who are not.'], ['Offline', 'Saved on the device and sent later.'], ['Follow-up', 'Absence alerts, calendar and low-attendance list.']],
    faq: [{ q: 'What if there is no internet in class?', a: 'Mark as usual. It syncs when the phone is online again.' }, { q: 'Can attendance be edited later?', a: 'Within the window your school sets; others need the right permission.' }] },
  { slug: 'parent-app', name: 'Parent app', title: 'School app for parents', description: 'Parents see attendance, pay fees, read circulars, check homework and results, message the teacher and follow the bus.',
    intro: 'Parents sign in with an OTP and see their own children’s attendance, fees, homework, results and circulars in one place.',
    points: [['No app store', 'Installs from the browser on Android and iPhone.'], ['Pay fees', 'Online with a receipt.'], ['Talk to school', 'Circulars, leave requests and messages to the class teacher.']],
    faq: [{ q: 'Can parents see other students?', a: 'No. Only their own children.' }, { q: 'Two children in the school?', a: 'Both appear under one sign-in.' }] },
  { slug: 'school-circulars', name: 'Circulars', title: 'School circular and notice software', description: 'Send circulars to parents, staff or chosen classes, with push notification, priority and read receipts.',
    intro: 'A circular reaches the right people with a notification, and the school can see how many have read it.',
    points: [['Choose who', 'Everyone, parents, staff or selected classes.'], ['Know it arrived', 'Read receipts and reach.'], ['Write faster', 'Optional AI draft that a person checks before publishing.']],
    faq: [{ q: 'Is this better than a WhatsApp group?', a: 'It keeps notices in one place, only to the chosen audience, and shows who read them.' }, { q: 'Can a circular be withdrawn?', a: 'Yes, by those allowed to publish.' }] },
  { slug: 'school-reports', name: 'Reports', title: 'School dashboard and reports', description: 'Live dashboard and attendance, fee collection and defaulter reports, exportable to Excel, CSV and PDF.',
    intro: 'The dashboard shows today’s attendance and the money collected and outstanding; reports can be filtered, sorted and exported.',
    points: [['Dashboard', 'Attendance, collection trend, payment methods, defaulters.'], ['Reports', 'Attendance, collection and defaulters.'], ['Export', 'Excel, CSV and PDF, for people with permission.']],
    faq: [{ q: 'Who can export data?', a: 'Only roles that have the permission.' }, { q: 'Is there an audit log?', a: 'Yes, every change is recorded.' }] },
  { slug: 'multi-campus-schools', name: 'Multi-campus schools', title: 'Software for schools with more than one campus', description: 'How VidyaOS works with several campuses today: a separate account per campus, data kept apart, one sign-in choice for people in two campuses.',
    intro: 'Today each campus has its own school account with its own data and settings. A person who belongs to two campuses chooses one after signing in. A combined dashboard across campuses is not available yet.',
    points: [['Separate data', 'One campus never sees another’s records.'], ['Own rules', 'Fees and settings per campus.'], ['Onboarding', 'We set up each campus; talk to us about a group.']],
    faq: [{ q: 'Is there one report for all campuses?', a: 'Not yet. Each campus has its own reports, which can be exported and combined.' }, { q: 'How are campuses priced?', a: 'Contact us for group pricing.' }] },
  { slug: 'franchise-school-chains', name: 'School chains', title: 'Software for franchise schools and school chains', description: 'VidyaOS for school chains: a separate secure account per school, central onboarding by Ethersoftex and group pricing on request.',
    intro: 'Each school in a chain gets its own separate account. Ethersoftex manages onboarding and plans centrally from its platform console; a console for the chain’s own head office is not available yet.',
    points: [['Isolation', 'Each school’s data is kept separate.'], ['Consistent setup', 'We onboard your schools the same way.'], ['Custom needs', 'Integrations can be discussed.']],
    faq: [{ q: 'Can our head office see all schools?', a: 'Not in the product today. Ask us about your requirement.' }, { q: 'Can schools join one by one?', a: 'Yes.' }] },
];
