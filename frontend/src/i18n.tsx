// English / Urdu strings and the language context. Urdu switches the whole layout to right-to-left.
import React, { createContext, PropsWithChildren, useCallback, useContext, useEffect, useMemo, useState } from "react";

import { storage } from "@/src/utils/storage";

export type Lang = "en" | "ur";
type Params = Record<string, string | number | null | undefined>;

// Each entry: [English, Urdu]
const S: Record<string, [string, string]> = {
  ok: ["OK", "ٹھیک ہے"],
  cancel: ["Cancel", "منسوخ"],
  continue: ["Continue", "آگے بڑھیں"],
  back: ["Back", "واپس"],
  save: ["Save", "محفوظ کریں"],
  saved: ["Saved", "محفوظ ہو گیا"],
  saved_body: ["Your details were saved.", "آپ کی معلومات محفوظ ہو گئیں۔"],
  remove: ["Remove", "ہٹائیں"],
  edit: ["Edit", "ترمیم"],
  name: ["Name", "نام"],
  phone: ["Phone", "فون"],
  time: ["Time", "وقت"],
  code: ["Code", "کوڈ"],
  join: ["Join", "شامل ہوں"],
  share: ["Share", "شیئر کریں"],
  none: ["None", "کوئی نہیں"],
  none_yet: ["Nothing added yet.", "ابھی کچھ شامل نہیں کیا گیا۔"],
  off: ["Off", "بند"],
  age: ["Age", "عمر"],
  photo: ["Photo", "تصویر"],
  van: ["Van", "وین"],
  driver: ["Driver", "ڈرائیور"],
  leader: ["Leader", "لیڈر"],
  contact: ["Contact", "رابطہ"],
  day: ["Day", "دن"],
  activity: ["Activity", "سرگرمی"],
  error: ["Something went wrong", "کچھ غلط ہو گیا"],
  no_connection: ["No connection. Please check your internet and try again.", "انٹرنیٹ کنکشن نہیں ہے۔ براہ کرم دوبارہ کوشش کریں۔"],
  offline_banner: ["Offline. Showing last saved information; updates will be sent when you reconnect.", "آف لائن۔ آخری محفوظ معلومات دکھائی جا رہی ہیں؛ کنکشن بحال ہونے پر اپڈیٹ بھیج دی جائیں گی۔"],
  map_offline: ["Map needs an internet connection.", "نقشے کے لیے انٹرنیٹ درکار ہے۔"],

  loc_title: ["Location for safety", "حفاظت کے لیے لوکیشن"],
  loc_why: ["Arfa Safety uses your location so your family or group can see where you are and find you in an emergency. It is shared only while this app is open, and only with your own family or group.", "ارفع سیفٹی آپ کی لوکیشن اس لیے استعمال کرتی ہے کہ آپ کا خاندان یا گروپ دیکھ سکے کہ آپ کہاں ہیں اور ہنگامی حالت میں آپ کو ڈھونڈ سکے۔ یہ صرف ایپ کھلی ہونے پر اور صرف آپ کے اپنے خاندان یا گروپ کے ساتھ شیئر ہوتی ہے۔"],
  allow: ["Allow", "اجازت دیں"],
  not_now: ["Not now", "ابھی نہیں"],
  loc_blocked_title: ["Location is turned off", "لوکیشن بند ہے"],
  loc_blocked: ["Location permission is blocked for this app. You can turn it on in your phone's Settings.", "اس ایپ کے لیے لوکیشن کی اجازت بند ہے۔ آپ اسے فون کی سیٹنگز میں آن کر سکتے ہیں۔"],
  open_settings: ["Open Settings", "سیٹنگز کھولیں"],
  push_off_title: ["Notifications are off", "نوٹیفکیشن بند ہیں"],
  push_off_body: ["Turn on notifications so you do not miss SOS and boarding alerts.", "نوٹیفکیشن آن کریں تاکہ ایس او ایس اور سوار ہونے کے الرٹ آپ سے نہ چھوٹیں۔"],

  ob1_title: ["See your loved ones on the map", "اپنے پیاروں کو نقشے پر دیکھیں"],
  ob1_body: ["Follow the school van live, or see your pilgrim group around Makkah and Madinah.", "اسکول وین کو براہ راست دیکھیں، یا مکہ اور مدینہ میں اپنے حج گروپ کو دیکھیں۔"],
  ob2_title: ["Help is one tap away", "مدد ایک بٹن کی دوری پر"],
  ob2_body: ["Press SOS to alert your family or group with your last location. Add up to 3 emergency contacts.", "ایس او ایس دبائیں تاکہ آپ کے خاندان یا گروپ کو آپ کی آخری لوکیشن کے ساتھ اطلاع مل جائے۔ 3 تک ہنگامی رابطے شامل کریں۔"],
  ob3_title: ["Your privacy comes first", "آپ کی رازداری سب سے پہلے"],
  ob3_body: ["Only your own family or group can see your information. No ads. No sharing with other companies.", "صرف آپ کا اپنا خاندان یا گروپ آپ کی معلومات دیکھ سکتا ہے۔ کوئی اشتہار نہیں۔ کسی دوسری کمپنی کے ساتھ شیئرنگ نہیں۔"],
  consent_title: ["Your consent", "آپ کی رضامندی"],
  consent_body: ["By continuing you agree that Arfa Safety may collect your location while the app is open, and the profile, medical and emergency contact details you enter, to show them to your own family or group. If you add a child, you confirm you are the child's parent or legal guardian. You can delete your data at any time in Settings.", "آگے بڑھنے سے آپ رضامند ہیں کہ ارفع سیفٹی ایپ کھلی ہونے پر آپ کی لوکیشن، اور آپ کی درج کردہ پروفائل، طبی اور ہنگامی رابطوں کی معلومات جمع کرے تاکہ انہیں آپ کے اپنے خاندان یا گروپ کو دکھایا جا سکے۔ اگر آپ کسی بچے کو شامل کرتے ہیں تو آپ تصدیق کرتے ہیں کہ آپ اس کے والدین یا قانونی سرپرست ہیں۔ آپ سیٹنگز میں کسی بھی وقت اپنا ڈیٹا حذف کر سکتے ہیں۔"],
  limits_note: ["Please note: a phone that is switched off, has no signal, or has this app closed cannot be tracked. You will see only its last known position.", "یاد رکھیں: جو فون بند ہو، جس میں سگنل نہ ہو، یا جس میں یہ ایپ بند ہو، اسے ٹریک نہیں کیا جا سکتا۔ آپ کو صرف اس کی آخری معلوم جگہ نظر آئے گی۔"],
  privacy_policy: ["Read privacy policy & terms", "رازداری کی پالیسی اور شرائط پڑھیں"],
  consent_agree: ["I agree — create account", "میں متفق ہوں — اکاؤنٹ بنائیں"],
  have_account: ["I already have an account", "میرا اکاؤنٹ پہلے سے موجود ہے"],

  login_title: ["Welcome back", "خوش آمدید"],
  email: ["Email", "ای میل"],
  password: ["Password", "پاس ورڈ"],
  login: ["Log in", "لاگ اِن"],
  create_account: ["Create account", "اکاؤنٹ بنائیں"],
  password_short: ["Password must be at least 8 characters.", "پاس ورڈ کم از کم 8 حروف کا ہونا چاہیے۔"],
  password_hint: ["Password (at least 8 characters)", "پاس ورڈ (کم از کم 8 حروف)"],
  choose_role: ["I am a…", "میں ہوں…"],
  role_parent: ["Parent / Family", "والدین / خاندان"],
  role_driver: ["Van driver", "وین ڈرائیور"],
  role_pilgrim: ["Pilgrim", "حاجی / زائر"],
  role_parent_hint: ["One account for your family. School van, SOS, and Umrah are inside the app.", "خاندان کے لیے ایک اکاؤنٹ۔ اسکول وین، ایس او ایس اور عمرہ ایپ کے اندر ہیں۔"],
  role_driver_hint: ["One driver account. Join a van with its code. Umrah and monitoring are inside the app.", "ایک ڈرائیور اکاؤنٹ۔ کوڈ سے وین میں شامل ہوں۔ عمرہ اور مانیٹرنگ ایپ کے اندر ہیں۔"],
  email_invalid: ["Enter a valid email address.", "درست ای میل درج کریں۔"],
  role_pilgrim_hint: ["Create or join a Hajj / Umrah group. Group leaders create the group.", "حج / عمرہ گروپ بنائیں یا اس میں شامل ہوں۔ گروپ لیڈر گروپ بناتا ہے۔"],
  full_name: ["Full name", "پورا نام"],
  phone_optional: ["Phone (optional)", "فون (اختیاری)"],
  consent_check: ["I agree to the privacy policy and to sharing my location with my family or group.", "میں رازداری کی پالیسی اور اپنے خاندان یا گروپ کے ساتھ لوکیشن شیئر کرنے سے متفق ہوں۔"],

  tab_map: ["Map", "نقشہ"],
  tab_alerts: ["Alerts", "الرٹس"],
  tab_settings: ["Settings", "سیٹنگز"],
  van_map: ["School van", "اسکول وین"],
  group_map: ["Group map", "گروپ کا نقشہ"],
  no_van_title: ["No van yet", "ابھی کوئی وین نہیں"],
  no_van_driver: ["Ask the parent for the van code, then join the van to start trips.", "والدین سے وین کوڈ لیں، پھر سفر شروع کرنے کے لیے وین میں شامل ہوں۔"],
  no_van_parent: ["Register your child's van, or join a trip with a family invite code.", "اپنے بچے کی وین رجسٹر کریں، یا خاندانی دعوتی کوڈ سے سفر میں شامل ہوں۔"],
  join_with_code: ["Join with a code", "کوڈ سے شامل ہوں"],
  manage_vans: ["Add or join a van", "وین شامل کریں یا اس میں شامل ہوں"],
  trip_active: ["Trip in progress", "سفر جاری ہے"],
  trip_idle: ["No active trip", "کوئی سفر جاری نہیں"],
  last_seen: ["Last location: {time}", "آخری لوکیشن: {time}"],
  no_location_yet: ["No location received yet", "ابھی کوئی لوکیشن موصول نہیں ہوئی"],
  last_known_note: ["The van's position updates about every 30 seconds while the driver's app is open.", "جب تک ڈرائیور کی ایپ کھلی ہو، وین کی جگہ تقریباً ہر 30 سیکنڈ بعد اپڈیٹ ہوتی ہے۔"],
  start_trip: ["Start trip", "سفر شروع کریں"],
  end_trip: ["End trip", "سفر ختم کریں"],
  no_children_on_van: ["No children are assigned to this van yet.", "ابھی اس وین میں کوئی بچہ شامل نہیں۔"],
  st_waiting: ["Waiting", "انتظار میں"],
  st_boarded: ["On board", "سوار ہے"],
  st_dropped: ["Dropped off", "اتر گیا"],
  boarded: ["Boarded", "سوار ہو گیا"],
  got_off: ["Got off", "اتر گیا"],
  needs_help: ["needs help", "کو مدد چاہیے"],
  no_group_title: ["No group yet", "ابھی کوئی گروپ نہیں"],
  no_group_body: ["Join your group with the code from your leader, or create a new group.", "اپنے لیڈر کے کوڈ سے گروپ میں شامل ہوں، یا نیا گروپ بنائیں۔"],
  create_or_join_group: ["Create or join a group", "گروپ بنائیں یا شامل ہوں"],
  makkah: ["Makkah", "مکہ"],
  madinah: ["Madinah", "مدینہ"],
  my_group: ["My group", "میرا گروپ"],
  share_my_location: ["Share my location", "میری لوکیشن شیئر کریں"],
  share_hint: ["Off until you turn it on. Only your group can see it, while this app is open.", "جب تک آپ آن نہ کریں، بند رہتی ہے۔ صرف آپ کا گروپ دیکھ سکتا ہے، جب تک ایپ کھلی ہو۔"],
  members_count: ["{n} members", "{n} ارکان"],
  sharing_count: ["{n} sharing location", "{n} لوکیشن شیئر کر رہے ہیں"],
  group_details: ["Members, meeting points & schedule", "ارکان، ملاقات کے مقامات اور شیڈول"],

  all_well: ["All is well", "سب خیریت ہے"],
  alerts_empty: ["Trip, boarding and emergency alerts will appear here.", "سفر، سوار ہونے اور ہنگامی الرٹس یہاں نظر آئیں گے۔"],
  a_trip_started: ["{van} has started its trip", "{van} نے سفر شروع کر دیا"],
  a_trip_ended: ["{van} has ended its trip", "{van} کا سفر ختم ہو گیا"],
  a_stop_approaching: ["{van} is approaching {stop}", "{van}، {stop} کے قریب پہنچ رہی ہے"],
  a_stop_arrived: ["{van} has arrived at {stop}", "{van}، {stop} پر پہنچ گئی"],
  a_child_boarded: ["{name} boarded {van}", "{name}، {van} میں سوار ہو گیا"],
  a_child_dropped: ["{name} got off {van}", "{name}، {van} سے اتر گیا"],
  a_sos: ["EMERGENCY! {name} pressed SOS", "ہنگامی حالت! {name} نے ایس او ایس دبایا"],
  a_lost: ["{name} is lost and needs help", "{name} راستہ بھول گئے ہیں اور مدد چاہیے"],
  a_checkin_ok: ["{name} checked in: I'm OK", "{name} نے اطلاع دی: میں ٹھیک ہوں"],
  a_checkin_missed: ["{name} missed a scheduled check-in", "{name} نے مقررہ وقت پر خیریت کی اطلاع نہیں دی"],

  sos_title: ["Emergency", "ہنگامی مدد"],
  sos_hint: ["Press SOS to alert your family or group with your last location.", "ایس او ایس دبائیں تاکہ آپ کے خاندان یا گروپ کو آپ کی آخری لوکیشن کے ساتھ اطلاع ملے۔"],
  sos_confirm_title: ["Send an emergency alert?", "ہنگامی الرٹ بھیجیں؟"],
  sos_confirm_body: ["Everyone in your van circle or group will be alerted with your last location.", "آپ کی وین یا گروپ کے تمام افراد کو آپ کی آخری لوکیشن کے ساتھ اطلاع دی جائے گی۔"],
  lost_confirm_title: ["Tell your group you are lost?", "گروپ کو بتائیں کہ آپ راستہ بھول گئے ہیں؟"],
  lost_confirm_body: ["Your whole group will see your last location on the map, even if location sharing is off.", "آپ کا پورا گروپ نقشے پر آپ کی آخری لوکیشن دیکھے گا، چاہے لوکیشن شیئرنگ بند ہو۔"],
  send_now: ["Send now", "ابھی بھیجیں"],
  sos_sent_title: ["Alert sent", "الرٹ بھیج دیا گیا"],
  sos_sent_body: ["Your alert and location were sent. If you are in danger, also call an emergency number below.", "آپ کا الرٹ اور لوکیشن بھیج دی گئی۔ اگر آپ خطرے میں ہیں تو نیچے دیے گئے ہنگامی نمبر پر بھی کال کریں۔"],
  sos_sent_noloc: ["Your alert was sent, but without a new location because location is not available. If you are in danger, also call an emergency number below.", "آپ کا الرٹ بھیج دیا گیا، لیکن نئی لوکیشن کے بغیر کیونکہ لوکیشن دستیاب نہیں۔ اگر آپ خطرے میں ہیں تو نیچے دیے گئے ہنگامی نمبر پر بھی کال کریں۔"],
  sos_queued_title: ["Not sent yet — no connection", "ابھی نہیں بھیجا گیا — کنکشن نہیں"],
  sos_queued_body: ["Your alert is saved and will be sent when this phone is back online with the app open. Nobody has been alerted yet. Use the emergency SMS or call an emergency number now.", "آپ کا الرٹ محفوظ ہے اور جب فون دوبارہ آن لائن ہو گا اور ایپ کھلی ہو گی تو بھیج دیا جائے گا۔ ابھی کسی کو اطلاع نہیں ملی۔ ابھی ہنگامی ایس ایم ایس استعمال کریں یا ہنگامی نمبر پر کال کریں۔"],
  im_lost: ["I'm lost / Help", "میں راستہ بھول گیا / مدد"],
  im_ok: ["I'm OK", "میں ٹھیک ہوں"],
  checkin_title: ["Check-in", "خیریت کی اطلاع"],
  checkin_sent: ["Your family or group was told you are OK.", "آپ کے خاندان یا گروپ کو بتا دیا گیا کہ آپ ٹھیک ہیں۔"],
  checkin_queued: ["No connection. Your check-in is saved and will be sent when you are back online.", "کنکشن نہیں ہے۔ آپ کی اطلاع محفوظ ہے اور آن لائن ہونے پر بھیج دی جائے گی۔"],
  sms_fallback: ["Emergency SMS to my contacts", "میرے رابطوں کو ہنگامی ایس ایم ایس"],
  sms_body: ["EMERGENCY! {name} needs help. Location: {where}", "ہنگامی حالت! {name} کو مدد چاہیے۔ لوکیشن: {where}"],
  sms_no_location: ["not available", "دستیاب نہیں"],
  sms_unavailable: ["This device cannot open the SMS app.", "یہ ڈیوائس ایس ایم ایس ایپ نہیں کھول سکتی۔"],
  no_contacts_title: ["No emergency contacts", "کوئی ہنگامی رابطہ نہیں"],
  no_contacts_body: ["Add at least one emergency contact to your profile first.", "پہلے اپنی پروفائل میں کم از کم ایک ہنگامی رابطہ شامل کریں۔"],
  add_contacts: ["Add contacts", "رابطے شامل کریں"],
  scheduled_checkins: ["Scheduled check-ins", "مقررہ خیریت کی اطلاع"],
  scheduled_hint: ["If you do not press \"I'm OK\" within this time, your family or group is alerted.", "اگر آپ اس وقت کے اندر \"میں ٹھیک ہوں\" نہ دبائیں تو آپ کے خاندان یا گروپ کو اطلاع دی جاتی ہے۔"],
  n_min: ["{n} min", "{n} منٹ"],
  n_hours: ["{n} h", "{n} گھنٹے"],
  emergency_numbers: ["Emergency numbers", "ہنگامی نمبر"],
  pk_police: ["Pakistan Police", "پاکستان پولیس"],
  pk_rescue: ["Pakistan Rescue", "پاکستان ریسکیو"],
  sa_police: ["Saudi Police", "سعودی پولیس"],
  sa_civil: ["Saudi Civil Defence", "سعودی شہری دفاع"],

  language: ["Language", "زبان"],
  profile_medical: ["Profile & medical card", "پروفائل اور طبی کارڈ"],
  my_children: ["My children", "میرے بچے"],
  vans_trips: ["Vans & trips", "وین اور سفر"],
  vans_trips_hint: ["Register a van or join with a code", "وین رجسٹر کریں یا کوڈ سے شامل ہوں"],
  privacy_terms: ["Privacy policy & terms", "رازداری کی پالیسی اور شرائط"],
  logout: ["Log out", "لاگ آؤٹ"],
  delete_title: ["Delete my data", "میرا ڈیٹا حذف کریں"],
  delete_hint: ["Removes your account and everything you added", "آپ کا اکاؤنٹ اور آپ کی شامل کردہ ہر چیز ہٹا دیتا ہے"],
  delete_body: ["This permanently deletes your account, children, vans, any group you lead and your alerts. It cannot be undone.", "یہ آپ کا اکاؤنٹ، بچے، وینیں، آپ کا بنایا ہوا گروپ اور آپ کے الرٹس مستقل طور پر حذف کر دے گا۔ یہ واپس نہیں ہو سکتا۔"],
  delete_confirm: ["Delete everything", "سب کچھ حذف کریں"],

  about_me: ["About me", "میرے بارے میں"],
  medical_card: ["Medical card", "طبی کارڈ"],
  medical_hint: ["Shown to your group leader in an emergency. Saved on this phone so you can view it offline.", "ہنگامی حالت میں آپ کے گروپ لیڈر کو دکھایا جاتا ہے۔ اس فون پر محفوظ رہتا ہے تاکہ آپ آف لائن بھی دیکھ سکیں۔"],
  blood_type: ["Blood type", "خون کا گروپ"],
  allergies: ["Allergies", "الرجی"],
  conditions: ["Medical conditions", "طبی مسائل"],
  emergency_contacts: ["Emergency contacts", "ہنگامی رابطے"],
  contacts_hint: ["Up to 3 people. Used for the emergency SMS.", "3 افراد تک۔ ہنگامی ایس ایم ایس کے لیے استعمال ہوتے ہیں۔"],

  add_child: ["Add child", "بچہ شامل کریں"],
  edit_child: ["Edit child", "بچے کی معلومات بدلیں"],
  medical_notes: ["Medical notes", "طبی نوٹس"],
  no_van_assigned: ["No van assigned", "کوئی وین مقرر نہیں"],
  remove_child_title: ["Remove child?", "بچے کو ہٹائیں؟"],
  remove_child_body: ["{name} will be removed from your account.", "{name} کو آپ کے اکاؤنٹ سے ہٹا دیا جائے گا۔"],
  photo_failed: ["The photo could not be uploaded.", "تصویر اپ لوڈ نہیں ہو سکی۔"],

  vanrole_owner: ["Your van", "آپ کی وین"],
  vanrole_driver: ["You drive this van", "آپ اس وین کے ڈرائیور ہیں"],
  vanrole_viewer: ["View only", "صرف دیکھنے کے لیے"],
  no_vans_yet: ["No vans yet.", "ابھی کوئی وین نہیں۔"],
  join_hint_driver: ["Enter the van code the parent gave you.", "وہ وین کوڈ درج کریں جو والدین نے آپ کو دیا ہے۔"],
  join_hint_family: ["Enter a family invite code to view a trip. You will not be able to control it.", "سفر دیکھنے کے لیے خاندانی دعوتی کوڈ درج کریں۔ آپ اسے کنٹرول نہیں کر سکیں گے۔"],
  register_van: ["Register a van", "وین رجسٹر کریں"],
  vehicle_id: ["Van name", "وین کا نام"],
  vehicle_id_ph: ["e.g. White Hiace", "مثلاً سفید ہائی ایس"],
  plate: ["Number plate", "نمبر پلیٹ"],
  driver_phone: ["Driver's phone", "ڈرائیور کا فون"],
  van_code: ["Driver code", "ڈرائیور کوڈ"],
  van_code_hint: ["Give this only to the van driver. It lets them share the van's location.", "یہ صرف وین ڈرائیور کو دیں۔ اس سے وہ وین کی لوکیشن شیئر کر سکتا ہے۔"],
  invite_code: ["Family invite code", "خاندانی دعوتی کوڈ"],
  invite_code_hint: ["Family members with this code can view the trip but cannot control it.", "اس کوڈ والے خاندان کے افراد سفر دیکھ سکتے ہیں لیکن کنٹرول نہیں کر سکتے۔"],
  route_stops: ["Route & stops", "راستہ اور اسٹاپ"],
  route_hint: ["Tap the map to place a stop, name it, then add it. Each stop gets a 150 m alert zone.", "اسٹاپ رکھنے کے لیے نقشے پر ٹیپ کریں، نام دیں، پھر شامل کریں۔ ہر اسٹاپ کا 150 میٹر الرٹ زون ہوتا ہے۔"],
  new_stop: ["New stop", "نیا اسٹاپ"],
  stop_name: ["Stop name", "اسٹاپ کا نام"],
  stop_name_ph: ["Home, School…", "گھر، اسکول…"],
  pin_set: ["Pin placed at {lat}, {lng}", "پن لگا دیا گیا: {lat}، {lng}"],
  pin_missing: ["Tap the map to place the pin.", "پن لگانے کے لیے نقشے پر ٹیپ کریں۔"],
  use_my_location: ["Use my current location", "میری موجودہ لوکیشن استعمال کریں"],
  no_position: ["Your location is not available right now.", "آپ کی لوکیشن ابھی دستیاب نہیں۔"],
  add_stop: ["Add stop", "اسٹاپ شامل کریں"],
  save_route: ["Save route", "راستہ محفوظ کریں"],
  route_saved: ["The route was saved.", "راستہ محفوظ ہو گیا۔"],
  delete_van_title: ["Delete this van", "یہ وین حذف کریں"],
  delete_van_body: ["The van, its route and its codes will be deleted for everyone.", "وین، اس کا راستہ اور اس کے کوڈ سب کے لیے حذف ہو جائیں گے۔"],

  group_pilgrims_only: ["Umrah is a service inside your parent or driver account.", "عمرہ آپ کے والدین یا ڈرائیور اکاؤنٹ کے اندر ایک سروس ہے۔"],
  land_tagline: ["Family van tracking, SOS, and Umrah — one account.", "خاندانی وین ٹریکنگ، ایس او ایس اور عمرہ — ایک اکاؤنٹ۔"],
  land_van: ["School van", "اسکول وین"],
  land_van_body: ["Parents and drivers share the trip while the app is open.", "والدین اور ڈرائیور ایپ کھلی ہونے پر سفر شیئر کرتے ہیں۔"],
  land_umrah: ["Umrah & Hajj", "عمرہ اور حج"],
  land_umrah_body: ["Join a group, share a meeting point, and send SOS. Live pins for the month are Pro.", "گروپ میں شامل ہوں، ملاقات کا مقام شیئر کریں، اور ایس او ایس بھیجیں۔ پورے مہینے کے لائیو پنز پرو میں ہیں۔"],
  land_sos: ["SOS", "ایس او ایس"],
  land_sos_body: ["One tap alerts your family. A lost alert stays visible even on the free plan.", "ایک ٹیپ سے خاندان کو الرٹ۔ کھو جانے کا الرٹ مفت پلان پر بھی نظر آتا ہے۔"],
  land_android: ["Android", "اینڈرائیڈ"],
  land_ios: ["iPhone", "آئی فون"],
  land_scan: ["Scan to download", "ڈاؤن لوڈ کے لیے اسکین کریں"],
  land_open: ["Continue in the browser", "براؤزر میں جاری رکھیں"],
  land_stores_note: ["Same app on Android and iPhone. Scan the code with your phone camera.", "وہی ایپ اینڈرائیڈ اور آئی فون پر۔ فون کے کیمرے سے کوڈ اسکین کریں۔"],
  services_title: ["Services", "سروسز"],
  service_umrah: ["Umrah & Hajj", "عمرہ اور حج"],
  service_umrah_free: ["Included on every account. Create or join a group, meeting points, and SOS. Live member pins need the monthly plan.", "ہر اکاؤنٹ میں شامل۔ گروپ بنائیں یا شامل ہوں، ملاقات کے مقامات، اور ایس او ایس۔ ارکان کے لائیو پنز ماہانہ پلان میں ہیں۔"],
  service_monitor: ["Full month monitoring", "پورے مہینے کی مانیٹرنگ"],
  service_monitor_body: ["Rs 50 for 30 days. Live locations for your Umrah group stay on for the whole month.", "30 دن کے لیے 50 روپے۔ آپ کے عمرہ گروپ کی لائیو لوکیشنز پورے مہینے آن رہتی ہیں۔"],
  service_subscribe: ["Activate full month · Rs 50", "پورا مہینہ فعال کریں · 50 روپے"],
  service_renew: ["Add another month · Rs 50", "ایک اور مہینہ شامل کریں · 50 روپے"],
  service_active: ["Monitoring is on until", "مانیٹرنگ اس وقت تک آن ہے"],
  service_pay_note: ["This switches the account to Pro for 30 days. The Play Store and App Store purchase will use this same switch once the store products are live.", "یہ اکاؤنٹ کو 30 دن کے لیے پرو کر دیتا ہے۔ پلے اسٹور اور ایپ اسٹور کی خریداری، پروڈکٹس کے آنے کے بعد، یہی سوئچ استعمال کرے گی۔"],
  service_open_umrah: ["Open Umrah group", "عمرہ گروپ کھولیں"],
  monitor_locked: ["Live pins are off until full month monitoring is on. An SOS or “I’m lost” alert still shows the location.", "پوری مہینے کی مانیٹرنگ آن ہونے تک لائیو پنز بند ہیں۔ ایس او ایس یا \"میں کھو گیا\" الرٹ کی لوکیشن پھر بھی نظر آتی ہے۔"],
  join_group: ["Join a group", "گروپ میں شامل ہوں"],
  create_group: ["Create a group", "گروپ بنائیں"],
  create_group_hint: ["You will be the group leader.", "آپ گروپ لیڈر ہوں گے۔"],
  group_name: ["Group name", "گروپ کا نام"],
  join_code: ["Group join code", "گروپ میں شمولیت کا کوڈ"],
  join_code_hint: ["Share this with your pilgrims so they can join.", "اسے اپنے حاجیوں کے ساتھ شیئر کریں تاکہ وہ شامل ہو سکیں۔"],
  sharing_on: ["Sharing location", "لوکیشن شیئر ہو رہی ہے"],
  sharing_off: ["Location sharing off", "لوکیشن شیئرنگ بند ہے"],
  remove_member: ["Remove member?", "رکن کو ہٹائیں؟"],
  leave_group: ["Leave group", "گروپ چھوڑیں"],
  leave_body: ["You will no longer see this group.", "آپ کو یہ گروپ مزید نظر نہیں آئے گا۔"],
  leave_leader_body: ["You are the leader. Leaving deletes the group for every member.", "آپ لیڈر ہیں۔ چھوڑنے سے گروپ تمام ارکان کے لیے حذف ہو جائے گا۔"],
  meeting_points: ["Meeting points", "ملاقات کے مقامات"],
  new_point: ["New meeting point", "ملاقات کا نیا مقام"],
  meeting_name_ph: ["e.g. Gate 79", "مثلاً گیٹ 79"],
  meeting_time_ph: ["e.g. After Isha", "مثلاً عشاء کے بعد"],
  add_meeting_point: ["Add meeting point", "ملاقات کا مقام شامل کریں"],
  itinerary: ["Daily schedule", "روزانہ کا شیڈول"],
  day_ph: ["e.g. Day 1 / 8 Dhul Hijjah", "مثلاً دن 1 / 8 ذوالحجہ"],
  activity_ph: ["e.g. Tawaf, bus to Mina", "مثلاً طواف، منیٰ کے لیے بس"],
  add_activity: ["Add to schedule", "شیڈول میں شامل کریں"],

  legal_what_title: ["What we collect", "ہم کیا جمع کرتے ہیں"],
  legal_what_body: ["Your name, email and phone; your location while the app is open and you are driving a trip, sharing with your group, or sending an alert; the children, vans, medical details and emergency contacts you enter; and photos of children you upload.", "آپ کا نام، ای میل اور فون؛ آپ کی لوکیشن جب ایپ کھلی ہو اور آپ سفر چلا رہے ہوں، گروپ کے ساتھ شیئر کر رہے ہوں یا الرٹ بھیج رہے ہوں؛ آپ کے درج کردہ بچے، وینیں، طبی معلومات اور ہنگامی رابطے؛ اور بچوں کی اپ لوڈ کردہ تصاویر۔"],
  legal_who_title: ["Who can see it", "کون دیکھ سکتا ہے"],
  legal_who_body: ["A child's full details are visible only to the parent who added the child. The van's driver sees the child's name and boarding status. People you invite see the van and trip. Pilgrim group members see each other's name and phone, and location only when sharing is on or help was requested. Only the group leader can open a member's medical card.", "بچے کی مکمل معلومات صرف اس والد یا والدہ کو نظر آتی ہیں جس نے بچے کو شامل کیا۔ وین کا ڈرائیور بچے کا نام اور سوار ہونے کی حالت دیکھتا ہے۔ جنہیں آپ دعوت دیں وہ وین اور سفر دیکھتے ہیں۔ گروپ کے ارکان ایک دوسرے کا نام اور فون دیکھتے ہیں، اور لوکیشن صرف تب جب شیئرنگ آن ہو یا مدد مانگی گئی ہو۔ کسی رکن کا طبی کارڈ صرف گروپ لیڈر کھول سکتا ہے۔"],
  legal_keep_title: ["How long we keep location", "ہم لوکیشن کتنی دیر رکھتے ہیں"],
  legal_keep_body: ["We keep only the most recent position, not a travel history. A van's last position is erased 72 hours after its trip ends, a person's last position 72 hours after it was recorded, and the location attached to an alert after 72 hours.", "ہم صرف تازہ ترین جگہ رکھتے ہیں، سفر کی تاریخ نہیں۔ وین کی آخری جگہ سفر ختم ہونے کے 72 گھنٹے بعد، کسی فرد کی آخری جگہ ریکارڈ ہونے کے 72 گھنٹے بعد، اور الرٹ کے ساتھ منسلک لوکیشن 72 گھنٹے بعد مٹا دی جاتی ہے۔"],
  legal_never_title: ["What we never do", "ہم کیا کبھی نہیں کرتے"],
  legal_never_body: ["No advertising. We do not sell your data or share it with other companies for their own use. Map images are loaded from OpenStreetMap, which receives the map area being viewed but not your identity.", "کوئی اشتہار نہیں۔ ہم آپ کا ڈیٹا نہ بیچتے ہیں اور نہ دوسری کمپنیوں کو ان کے اپنے استعمال کے لیے دیتے ہیں۔ نقشے کی تصاویر اوپن اسٹریٹ میپ سے آتی ہیں، جسے دیکھا جانے والا علاقہ معلوم ہوتا ہے لیکن آپ کی شناخت نہیں۔"],
  legal_rights_title: ["Your choices", "آپ کے اختیارات"],
  legal_rights_body: ["You can turn location sharing off, edit your details, and use \"Delete my data\" in Settings to remove your account and records. Uploaded photos become inaccessible immediately when deleted; the stored file itself may remain in storage until it is cleared by the operator.", "آپ لوکیشن شیئرنگ بند کر سکتے ہیں، اپنی معلومات بدل سکتے ہیں، اور سیٹنگز میں \"میرا ڈیٹا حذف کریں\" سے اپنا اکاؤنٹ اور ریکارڈ ہٹا سکتے ہیں۔ حذف ہونے پر اپ لوڈ کردہ تصاویر فوراً ناقابلِ رسائی ہو جاتی ہیں؛ محفوظ فائل آپریٹر کے صاف کرنے تک اسٹوریج میں رہ سکتی ہے۔"],
  legal_limits_title: ["Limits of this app", "اس ایپ کی حدود"],
  legal_limits_body: ["This app is an aid, not a guarantee of safety, and not a replacement for emergency services. Location is shared only while the app is open. A phone that is off, offline or has the app closed shows only its last known position. Alerts sent without a connection are delivered only after the phone reconnects.", "یہ ایپ ایک مدد ہے، حفاظت کی ضمانت نہیں، اور ہنگامی خدمات کا متبادل نہیں۔ لوکیشن صرف ایپ کھلی ہونے پر شیئر ہوتی ہے۔ جو فون بند ہو، آف لائن ہو یا جس میں ایپ بند ہو، اس کی صرف آخری معلوم جگہ نظر آتی ہے۔ کنکشن کے بغیر بھیجے گئے الرٹس فون کے دوبارہ جڑنے کے بعد ہی پہنچتے ہیں۔"],
  legal_terms_title: ["Terms of use", "استعمال کی شرائط"],
  legal_terms_body: ["Use this app only to keep your own family or group safe, and only track people who know and agree. Children must be added by their parent or legal guardian. This text is a plain-language summary and has not yet been reviewed by a lawyer for Pakistani or Saudi (PDPL) law.", "اس ایپ کو صرف اپنے خاندان یا گروپ کی حفاظت کے لیے استعمال کریں، اور صرف ان لوگوں کو ٹریک کریں جو جانتے اور رضامند ہوں۔ بچوں کو ان کے والدین یا قانونی سرپرست ہی شامل کریں۔ یہ متن سادہ زبان میں خلاصہ ہے اور ابھی کسی وکیل نے پاکستانی یا سعودی (پی ڈی پی ایل) قانون کے مطابق اس کا جائزہ نہیں لیا۔"],
};

type I18n = { lang: Lang; rtl: boolean; ready: boolean; onboarded: boolean; t: (key: string, params?: Params) => string; setLang: (l: Lang) => void; setOnboarded: () => Promise<void> };

const I18nContext = createContext<I18n | null>(null);

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n must be inside I18nProvider");
  return value;
}

export function I18nProvider({ children }: PropsWithChildren) {
  const [lang, setLangState] = useState<Lang>("en");
  const [onboarded, setOnboardedState] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    (async () => {
      const saved: string | null = await storage.getItem<string>("lang", "en");
      setLangState(saved === "ur" ? "ur" : "en");
      const done: boolean | null = await storage.getItem<boolean>("onboarded", false);
      setOnboardedState(done === true);
      setReady(true);
    })();
  }, []);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    storage.setItem("lang", l);
  }, []);
  const setOnboarded = useCallback(async () => {
    setOnboardedState(true);
    await storage.setItem("onboarded", true);
  }, []);
  const t = useCallback(
    (key: string, params?: Params) => {
      const entry = S[key];
      const text = entry ? entry[lang === "ur" ? 1 : 0] : key;
      return params ? text.replace(/\{(\w+)\}/g, (_, k) => String(params[k] ?? "")) : text;
    },
    [lang],
  );
  const value = useMemo(() => ({ lang, rtl: lang === "ur", ready, onboarded, t, setLang, setOnboarded }), [lang, ready, onboarded, t, setLang, setOnboarded]);
  return <I18nProvider_ value={value}>{children}</I18nProvider_>;
}

const I18nProvider_ = I18nContext.Provider;
