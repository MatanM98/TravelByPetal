/* =========================================================
   Travel By Petal — Trip Builder catalog
   Indicative prices in ILS (₪), rounded; they are estimates only and the
   page says so. Update them here.
     per: 'pp'   per person
          'veh'  per vehicle (up to 4 travellers per vehicle)
          'grp'  once for the whole group
          'free' no charge
     hotels: per room per night (2 travellers per room by default)
   Destination keys match the slugs of the destinations table, so the
   admin panel can show their titles in the usage statistics.
   ========================================================= */
(function () {
    'use strict';
    function I(id, icon, price, per, he, en, dhe, den, extra) {
        var o = { id: id, icon: icon, price: price, per: per, he: he, en: en, dhe: dhe || '', den: den || '' };
        if (extra) for (var k in extra) o[k] = extra[k];
        return o;
    }
    function H(id, price, he, en, dhe, den) { return I(id, '🏨', price, 'room', he, en, dhe, den); }
    var FINE = { fine: true }; // not added to suggested plans automatically
    var TRANSFER_D = ['רכב פרטי עד 4 נוסעים, הלוך או חזור', 'Private car for up to 4 travellers, either way'];

    window.TBP_TRIP_DATA = {
        order: ['dubai', 'india', 'athens', 'rome', 'barcelona', 'london', 'vietnam'],
        destinations: {
            dubai: {
                he: 'דובאי', en: 'Dubai', emoji: '🏙️',
                tip: ['העונה הנעימה: נובמבר–מרץ. בקיץ חם מאוד, אבל המלונות זולים יותר.', 'Best season: November–March. Summers are very hot, but hotels are cheaper.'],
                hotels: [
                    H('lux', 2200, 'אתר נופש יוקרתי 5★', 'Luxury 5★ resort', 'למשל Atlantis The Palm — חוף פרטי ופארק מים', 'e.g. Atlantis The Palm — private beach and water park'),
                    H('up', 850, 'מלון 5★ בעיר', '5★ city hotel', 'למשל JW Marriott Marquis, ליד דאונטאון', 'e.g. JW Marriott Marquis, near Downtown'),
                    H('mid', 450, 'מלון 3–4★ מודרני', 'Modern 3–4★ hotel', 'למשל Rove Downtown, קרוב לבורג׳ חליפה', 'e.g. Rove Downtown, close to the Burj Khalifa'),
                    H('bud', 300, 'מלון חסכוני', 'Budget hotel', 'למשל Premier Inn — פשוט, נקי ומשתלם', 'e.g. Premier Inn — simple, clean, good value')
                ],
                activities: [
                    I('safari', '🏜️', 250, 'pp', 'ספארי במדבר וארוחת BBQ', 'Desert safari & BBQ dinner', 'ג׳יפים בדיונות, רכיבה על גמל ומופעים', '4×4 dune drive, camel ride and live shows'),
                    I('burj', '🏢', 180, 'pp', 'בורג׳ חליפה — At the Top', 'Burj Khalifa — At the Top', 'תצפית מהקומות 124–125', 'Observation decks on levels 124–125'),
                    I('dhow', '🚢', 230, 'pp', 'שייט דאו עם ארוחת ערב', 'Dhow dinner cruise', 'שייט ערב במרינה, כולל מזנון', 'Evening cruise in the Marina with a buffet'),
                    I('abudhabi', '🕌', 380, 'pp', 'טיול יום לאבו דאבי', 'Abu Dhabi day trip', 'המסגד הגדול והלובר אבו דאבי', 'The Grand Mosque and the Louvre Abu Dhabi'),
                    I('aquarium', '🐠', 160, 'pp', 'האקווריום בדובאי מול', 'Dubai Mall Aquarium', 'אקווריום ענק וגן חיות תת-ימי', 'Giant aquarium and underwater zoo'),
                    I('waterpark', '🌊', 360, 'pp', 'פארק המים Aquaventure', 'Aquaventure Waterpark', 'מגלשות ונהר עצל באטלנטיס', 'Slides and a lazy river at Atlantis'),
                    I('frame', '🖼️', 60, 'pp', 'דובאי פריים', 'Dubai Frame', 'תצפית על העיר הישנה והחדשה', 'Views of old and new Dubai'),
                    I('jetski', '🏄', 330, 'pp', 'אופנוע ים — 30 דקות', 'Jet ski — 30 minutes', 'עם נוף לבורג׳ אל ערב', 'With views of the Burj Al Arab'),
                    I('garden', '🌸', 95, 'pp', 'גן הפרחים Miracle Garden', 'Dubai Miracle Garden', 'פתוח רק בעונה (בערך אוקטובר–מאי)', 'Seasonal (roughly October–May)')
                ],
                food: [
                    I('teahouse', '🫖', 110, 'pp', 'ארוחה אמירתית מסורתית', 'Traditional Emirati meal', 'למשל Arabian Tea House בשכונת אל פהידי', 'e.g. Arabian Tea House in Al Fahidi'),
                    I('streetfood', '🥙', 300, 'pp', 'סיור אוכל רחוב בדובאי הישנה', 'Old Dubai street-food tour', 'טעימות בדיירה ובשווקים', 'Tastings in Deira and the souks'),
                    I('brunch', '🥂', 500, 'pp', 'בראנץ׳ שישי במלון', 'Friday brunch at a hotel', 'מסורת דובאית — מזנון חגיגי', 'A Dubai tradition — a lavish buffet'),
                    I('seafood', '🦞', 550, 'pp', 'ארוחת פירות ים על המזח', 'Seafood dinner on the pier', 'למשל Pierchic — ארוחה מעל המים', 'e.g. Pierchic — dining over the water', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 180, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', TRANSFER_D[0], TRANSFER_D[1]),
                    I('metro', '🚇', 25, 'pp', 'כרטיס יומי למטרו', 'Metro day pass', 'נסיעות ללא הגבלה במשך יום', 'Unlimited rides for a day'),
                    I('car', '🚗', 170, 'veh', 'השכרת רכב ליום', 'Car rental (per day)', 'רכב קטן, לא כולל דלק', 'Economy car, fuel not included')
                ]
            },
            india: {
                he: 'הודו', en: 'India', emoji: '🕌',
                tip: ['הודו ענקית — כדאי להתמקד באזור אחד או שניים. המחירים כאן מבוססים על דלהי, אגרה וג׳איפור.', 'India is huge — focus on one or two regions. Prices here are based on Delhi, Agra and Jaipur.'],
                hotels: [
                    H('lux', 1000, 'מלון ארמון 5★', '5★ palace hotel', 'למשל Taj Palace בניו דלהי', 'e.g. Taj Palace, New Delhi'),
                    H('up', 650, 'מלון 5★ ליד הטאג׳ מהאל', '5★ hotel near the Taj Mahal', 'למשל ITC Mughal באגרה', 'e.g. ITC Mughal, Agra'),
                    H('mid', 250, 'מלון 3★ נוח', 'Comfortable 3★ hotel', 'מיקום מרכזי, ארוחת בוקר כלולה', 'Central, breakfast included'),
                    H('bud', 80, 'הוסטל מטיילים — חדר פרטי', 'Backpacker hostel — private room', 'למשל Zostel', 'e.g. Zostel')
                ],
                activities: [
                    I('taj', '🕌', 180, 'pp', 'הטאג׳ מהאל בזריחה', 'The Taj Mahal at sunrise', 'סיור מודרך, כולל כניסה', 'Guided tour, entry included'),
                    I('jaipur', '🏰', 180, 'pp', 'ג׳איפור — מבצר אמבר וארמון העיר', 'Jaipur — Amber Fort & City Palace', 'סיור מודרך בעיר הוורודה', 'Guided tour of the Pink City'),
                    I('delhifood', '🍛', 130, 'pp', 'סיור אוכל רחוב בדלהי העתיקה', 'Old Delhi street-food walk', 'כולל נסיעה בריקשה', 'Includes a rickshaw ride'),
                    I('kerala', '🚣', 300, 'pp', 'שייט בתעלות קרלה', 'Kerala backwaters cruise', 'יום שלם בסירת בית', 'A full day on a houseboat'),
                    I('varanasi', '🛶', 50, 'pp', 'שייט זריחה בוואראנסי', 'Sunrise boat ride in Varanasi', 'טקסי הבוקר על הגנגס', 'Morning rituals on the Ganges'),
                    I('yoga', '🧘', 60, 'pp', 'שיעור יוגה ברישיקש', 'Yoga class in Rishikesh', 'על גדות הגנגס', 'On the banks of the Ganges')
                ],
                food: [
                    I('thali', '🍛', 30, 'pp', 'ארוחת טאלי', 'Thali lunch', 'מגש מנות מסורתי, צמחוני ברובו', 'A traditional platter, mostly vegetarian'),
                    I('karims', '🍖', 50, 'pp', 'מטבח מוגולי ב-Karim\'s', 'Mughlai classics at Karim\'s', 'מוסד ותיק ליד מסגד ג׳אמה', 'A landmark near Jama Masjid'),
                    I('accent', '🍽️', 400, 'pp', 'תפריט טעימות הודי מודרני', 'Modern Indian tasting menu', 'למשל Indian Accent בניו דלהי', 'e.g. Indian Accent, New Delhi', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 90, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', TRANSFER_D[0], TRANSFER_D[1]),
                    I('train', '🚆', 60, 'pp', 'רכבת מהירה בין ערים', 'Express train between cities', 'למשל דלהי–אגרה, קרון ממוזג', 'e.g. Delhi–Agra, air-conditioned'),
                    I('driver', '🚗', 220, 'veh', 'רכב עם נהג ליום', 'Car with driver (per day)', 'הדרך הנוחה לנוע בין אתרים', 'The easy way to get between sights')
                ]
            },
            athens: {
                he: 'אתונה', en: 'Athens', emoji: '🏛️',
                tip: ['כדאי לשלב יום או יומיים באיים. העונות הנעימות: אפריל–יוני וספטמבר–אוקטובר.', 'Add a day or two on the islands. Best seasons: April–June and September–October.'],
                hotels: [
                    H('lux', 2000, 'מלון 5★ בכיכר סינטגמה', '5★ hotel on Syntagma Square', 'למשל Hotel Grande Bretagne', 'e.g. Hotel Grande Bretagne'),
                    H('up', 950, 'מלון 4★ בפלאקה', '4★ hotel in Plaka', 'למשל Electra Palace — נוף לאקרופוליס', 'e.g. Electra Palace — Acropolis views'),
                    H('mid', 550, 'מלון 3★ במרכז', 'Central 3★ hotel', 'קרוב למונסטירקי ולמטרו', 'Near Monastiraki and the metro'),
                    H('bud', 400, 'דירות סטודיו חסכוניות', 'Budget studio apartments', 'למשל Athens Studios', 'e.g. Athens Studios')
                ],
                activities: [
                    I('acropolis', '🏛️', 260, 'pp', 'האקרופוליס — סיור מודרך', 'Acropolis guided tour', 'כולל כניסה לאתר', 'Entry included'),
                    I('islands', '⛴️', 500, 'pp', 'שייט יום לאיים', 'Island day cruise', 'אגינה, פורוס והידרה, כולל ארוחת צהריים', 'Aegina, Poros and Hydra, lunch included'),
                    I('sounion', '🌅', 250, 'pp', 'שקיעה במקדש פוסידון', 'Sunset at the Temple of Poseidon', 'כף סוניון, כחצי יום', 'Cape Sounion, about half a day'),
                    I('plakafood', '🥗', 300, 'pp', 'סיור אוכל בפלאקה ובמונסטירקי', 'Plaka & Monastiraki food tour', 'טעימות בטברנות ובשוק', 'Tastings in tavernas and the market'),
                    I('delphi', '🏺', 450, 'pp', 'טיול יום לדלפי', 'Delphi day trip', 'האתר העתיק והמוזיאון', 'The ancient site and its museum'),
                    I('cooking', '👨‍🍳', 320, 'pp', 'סדנת בישול יווני', 'Greek cooking class', 'מבשלים ואוכלים יחד', 'Cook and eat together')
                ],
                food: [
                    I('taverna', '🐟', 120, 'pp', 'ארוחה בטברנה בפלאקה', 'Dinner at a Plaka taverna', 'מטבח יווני קלאסי', 'Classic Greek cooking'),
                    I('souvlaki', '🥙', 40, 'pp', 'סובלאקי ואוכל רחוב', 'Souvlaki & street food', 'ארוחה מהירה וטעימה', 'Quick and tasty'),
                    I('mikrolimano', '🦐', 250, 'pp', 'פירות ים במיקרולימנו', 'Seafood in Mikrolimano', 'מסעדות על המים בפיראוס', 'Waterfront restaurants in Piraeus'),
                    I('rooftop', '🍷', 300, 'pp', 'ארוחת ערב על גג עם נוף לאקרופוליס', 'Rooftop dinner with Acropolis views', 'מושלם לערב האחרון', 'Perfect for the last night', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 220, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', TRANSFER_D[0], TRANSFER_D[1]),
                    I('metroair', '🚇', 40, 'pp', 'מטרו משדה התעופה', 'Airport metro', 'כרטיס לכיוון אחד', 'One-way ticket'),
                    I('pass', '🎫', 20, 'pp', 'כרטיס תחבורה ל-24 שעות', '24-hour transport ticket', 'מטרו, אוטובוסים וחשמליות', 'Metro, buses and trams')
                ]
            },
            rome: {
                he: 'רומא', en: 'Rome', emoji: '🏟️',
                tip: ['את האתרים המבוקשים (הוותיקן, הקולוסיאום, גלריה בורגזה) כדאי להזמין מראש.', 'Book the popular sights (the Vatican, the Colosseum, the Borghese Gallery) in advance.'],
                hotels: [
                    H('lux', 4000, 'מלון יוקרה 5★', 'Luxury 5★ hotel', 'למשל Hotel de Russie ליד פיאצה דל פופולו', 'e.g. Hotel de Russie by Piazza del Popolo'),
                    H('up', 1100, 'מלון 4★ במרכז', 'Central 4★ hotel', 'למשל Hotel Artemide', 'e.g. Hotel Artemide'),
                    H('mid', 750, 'מלון בוטיק 3★', '3★ boutique hotel', 'למשל Hotel Lancelot ליד הקולוסיאום', 'e.g. Hotel Lancelot near the Colosseum'),
                    H('bud', 450, 'הוסטל — חדר פרטי', 'Hostel — private room', 'למשל Generator Rome', 'e.g. Generator Rome')
                ],
                activities: [
                    I('colosseum', '🏛️', 260, 'pp', 'הקולוסיאום והפורום הרומי', 'Colosseum & Roman Forum', 'סיור מודרך בלי תורים', 'Guided, skip-the-line'),
                    I('vatican', '⛪', 290, 'pp', 'מוזיאוני הוותיקן והקפלה הסיסטינית', 'Vatican Museums & Sistine Chapel', 'סיור מודרך', 'Guided tour'),
                    I('walk', '🚶', 25, 'pp', 'סיור עצמאי במרכז ההיסטורי', 'Self-guided historic centre walk', 'הפנתיאון, מזרקת טרווי ומדרגות ספרד', 'The Pantheon, Trevi Fountain and Spanish Steps'),
                    I('trastevere', '🍕', 380, 'pp', 'סיור אוכל בטרסטוורה', 'Trastevere food tour', 'שלוש שעות של טעימות', 'Three hours of tastings'),
                    I('borghese', '🎨', 100, 'pp', 'גלריה בורגזה', 'Borghese Gallery', 'ברניני וקאראווג׳ו — בהזמנה מראש', 'Bernini and Caravaggio — booking required'),
                    I('cooking', '🍝', 340, 'pp', 'סדנת פסטה וטירמיסו', 'Pasta & tiramisù class', 'מבשלים כמו רומאים', 'Cook like a Roman'),
                    I('amalfi', '🏖️', 650, 'pp', 'טיול יום לחוף אמלפי', 'Amalfi Coast day trip', 'יום ארוך, יציאה מרומא', 'A long day out from Rome')
                ],
                food: [
                    I('trattoria', '🍝', 200, 'pp', 'ארוחת ערב בטרטוריה', 'Dinner at a trattoria', 'קרבונרה וקאצ׳ו א פפה', 'Carbonara and cacio e pepe'),
                    I('pizza', '🍕', 80, 'pp', 'פיצה רומאית', 'Roman pizza', 'למשל Da Baffetto', 'e.g. Da Baffetto'),
                    I('deli', '🍷', 260, 'pp', 'מעדנייה ובר יין', 'Deli & wine bar', 'למשל Roscioli', 'e.g. Roscioli'),
                    I('finedining', '🍽️', 1200, 'pp', 'ארוחת טעימות במסעדת מישלן', 'Michelin-starred tasting menu', 'לערב מיוחד', 'For a special night', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 260, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', 'פיומיצ׳ינו ↔ מרכז העיר, עד 4 נוסעים', 'Fiumicino ↔ city centre, up to 4 travellers'),
                    I('leonardo', '🚆', 60, 'pp', 'רכבת לאונרדו אקספרס', 'Leonardo Express train', 'פיומיצ׳ינו ↔ טרמיני, כיוון אחד', 'Fiumicino ↔ Termini, one way'),
                    I('romapass', '🎫', 220, 'pp', 'Roma Pass ל-72 שעות', 'Roma Pass (72 hours)', 'תחבורה ציבורית וכניסה לשני אתרים', 'Public transport and entry to two sights'),
                    I('metro', '🚇', 40, 'pp', 'כרטיס תחבורה ל-24 שעות', '24-hour transport ticket', 'מטרו ואוטובוסים', 'Metro and buses')
                ]
            },
            barcelona: {
                he: 'ברצלונה', en: 'Barcelona', emoji: '🎭',
                tip: ['כרטיסים לסגרדה פמיליה ולפארק גואל נגמרים מהר — כדאי להזמין מראש.', 'Tickets for the Sagrada Família and Park Güell sell out — book ahead.'],
                hotels: [
                    H('lux', 2000, 'מלון 5★ על החוף', '5★ beachfront hotel', 'למשל W Barcelona', 'e.g. W Barcelona'),
                    H('up', 1000, 'מלון 4★ ברמבלס', '4★ hotel on La Rambla', 'למשל Hotel 1898', 'e.g. Hotel 1898'),
                    H('mid', 700, 'מלון 3★ במרכז', 'Central 3★ hotel', 'למשל Hotel Jazz', 'e.g. Hotel Jazz'),
                    H('bud', 450, 'הוסטל — חדר פרטי', 'Hostel — private room', 'למשל Generator Barcelona', 'e.g. Generator Barcelona')
                ],
                activities: [
                    I('sagrada', '⛪', 190, 'pp', 'סגרדה פמיליה', 'Sagrada Família', 'סיור מודרך בלי תורים', 'Guided, skip-the-line'),
                    I('guell', '🎨', 75, 'pp', 'פארק גואל', 'Park Güell', 'האזור המונומנטלי של גאודי', 'Gaudí\'s monumental zone'),
                    I('gothic', '🏰', 90, 'pp', 'סיור ברובע הגותי', 'Gothic Quarter walking tour', 'סיור מודרך ברגל', 'Guided walk'),
                    I('batllo', '🏠', 160, 'pp', 'קאסה באטיו', 'Casa Batlló', 'הבית המפורסם של גאודי', 'Gaudí\'s famous house'),
                    I('montserrat', '⛰️', 300, 'pp', 'טיול יום למונטסראט', 'Montserrat day trip', 'המנזר שבהרים', 'The mountain monastery'),
                    I('sailing', '⛵', 220, 'pp', 'שייט שקיעה בקטמרן', 'Sunset catamaran sail', 'כולל משקה', 'A drink included'),
                    I('flamenco', '💃', 200, 'pp', 'מופע פלמנקו', 'Flamenco show', 'מופע מסורתי בטבלאו', 'A traditional tablao show'),
                    I('boqueria', '🥘', 0, 'free', 'שוק לה בוקריה', 'La Boqueria market', 'הכניסה חופשית', 'Free to walk around')
                ],
                food: [
                    I('market', '🥗', 100, 'pp', 'ארוחת צהריים בבוקריה', 'Lunch at La Boqueria', 'דוכני אוכל טרי בשוק', 'Fresh market stalls'),
                    I('tapas', '🦐', 280, 'pp', 'טאפאס ברובע אל בורן', 'Tapas in El Born', 'למשל Cal Pep', 'e.g. Cal Pep'),
                    I('paella', '🥘', 180, 'pp', 'פאייה מול הים', 'Paella by the sea', 'בברצלונטה', 'In Barceloneta'),
                    I('finedining', '🍽️', 1000, 'pp', 'ארוחת טעימות במסעדת מישלן', 'Michelin-starred tasting menu', 'לערב מיוחד', 'For a special night', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 230, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', TRANSFER_D[0], TRANSFER_D[1]),
                    I('aerobus', '🚌', 30, 'pp', 'Aerobús לכיכר קטלוניה', 'Aerobús to Plaça Catalunya', 'כיוון אחד', 'One way'),
                    I('tcasual', '🚇', 50, 'pp', 'כרטיסייה ל-10 נסיעות (T-casual)', 'T-casual (10 rides)', 'מטרו ואוטובוסים', 'Metro and buses')
                ]
            },
            london: {
                he: 'לונדון', en: 'London', emoji: '💂',
                tip: ['רוב המוזיאונים הלאומיים בלונדון פתוחים בחינם.', 'Most of London\'s national museums are free.'],
                hotels: [
                    H('lux', 4500, 'מלון 5★ איקוני', 'Iconic 5★ hotel', 'למשל The Ritz', 'e.g. The Ritz'),
                    H('up', 1300, 'מלון 4★ בווסט אנד', '4★ hotel in the West End', 'למשל Strand Palace', 'e.g. Strand Palace'),
                    H('mid', 750, 'מלון 3★ מודרני', 'Modern 3★ hotel', 'למשל Point A — חדרים קומפקטיים', 'e.g. Point A — compact rooms'),
                    H('bud', 500, 'הוסטל — חדר פרטי', 'Hostel — private room', 'למשל Generator London', 'e.g. Generator London')
                ],
                activities: [
                    I('tower', '🏰', 170, 'pp', 'מצודת לונדון ותכשיטי הכתר', 'Tower of London & Crown Jewels', 'כולל כניסה', 'Entry included'),
                    I('museum', '🏛️', 0, 'free', 'המוזיאון הבריטי', 'The British Museum', 'הכניסה חופשית', 'Free entry'),
                    I('westend', '🎭', 400, 'pp', 'מחזמר בווסט אנד', 'West End musical', 'מקום ישיבה בטווח מחירים בינוני', 'A mid-range seat'),
                    I('eye', '🎡', 170, 'pp', 'הלונדון איי', 'The London Eye', 'תצפית על התמזה', 'Views over the Thames'),
                    I('potter', '⚡', 480, 'pp', 'סיור באולפני הארי פוטר', 'Harry Potter studio tour', 'כולל הסעה מלונדון', 'Transport from London included'),
                    I('cruise', '🚢', 120, 'pp', 'שייט על התמזה', 'Thames river cruise', 'מווסטמינסטר לגריניץ׳', 'Westminster to Greenwich'),
                    I('stonehenge', '🪨', 550, 'pp', 'טיול יום לסטונהנג׳ ולבאת׳', 'Stonehenge & Bath day trip', 'כולל כניסה לסטונהנג׳', 'Stonehenge entry included')
                ],
                food: [
                    I('borough', '🥙', 90, 'pp', 'אוכל רחוב בבורו מרקט', 'Street food at Borough Market', 'דוכנים מכל העולם', 'Stalls from around the world'),
                    I('pub', '🍺', 120, 'pp', 'ארוחה בפאב — פיש אנד צ׳יפס', 'Pub dinner — fish & chips', 'חוויה בריטית קלאסית', 'A British classic'),
                    I('dishoom', '🍛', 170, 'pp', 'ארוחה בבית קפה בסגנון בומביי', 'Bombay-style café meal', 'למשל Dishoom', 'e.g. Dishoom'),
                    I('tea', '🫖', 380, 'pp', 'תה של אחר הצהריים במלון קלאסי', 'Afternoon tea at a classic hotel', 'כריכונים, סקונס ועוגות', 'Sandwiches, scones and cakes'),
                    I('finedining', '🍽️', 1200, 'pp', 'ארוחת טעימות במסעדת מישלן', 'Michelin-starred tasting menu', 'לערב מיוחד', 'For a special night', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 450, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', TRANSFER_D[0], TRANSFER_D[1]),
                    I('hex', '🚆', 120, 'pp', 'הית׳רו אקספרס', 'Heathrow Express', 'לתחנת פדינגטון, כיוון אחד', 'To Paddington, one way'),
                    I('elizabeth', '🚇', 65, 'pp', 'קו אליזבת משדה התעופה', 'Elizabeth line from Heathrow', 'זול יותר ומעט איטי יותר', 'Cheaper, a little slower'),
                    I('oyster', '🎫', 45, 'pp', 'תחבורה ציבורית ליום', 'Public transport (per day)', 'תקרה יומית באזורים 1–2', 'Daily cap, zones 1–2')
                ]
            },
            vietnam: {
                he: 'וייטנאם', en: 'Vietnam', emoji: '🌴',
                tip: ['וייטנאם ארוכה: הצפון (האנוי, הא לונג), המרכז (הוי אן) והדרום (הו צ׳י מין סיטי). טיסות פנים חוסכות זמן.', 'Vietnam is long: the north (Hanoi, Ha Long), the centre (Hoi An) and the south (Ho Chi Minh City). Domestic flights save time.'],
                hotels: [
                    H('lux', 1300, 'מלון קולוניאלי 5★', '5★ colonial landmark', 'למשל Sofitel Legend Metropole בהאנוי', 'e.g. Sofitel Legend Metropole, Hanoi'),
                    H('up', 450, 'מלון בוטיק 4★ ברובע העתיק', '4★ boutique in the Old Quarter', 'למשל La Siesta בהאנוי', 'e.g. La Siesta, Hanoi'),
                    H('mid', 200, 'מלון 3★', '3★ hotel', 'נוח ומרכזי, ארוחת בוקר כלולה', 'Comfortable and central, breakfast included'),
                    H('bud', 90, 'הוסטל — חדר פרטי', 'Hostel — private room', 'למשל Hanoi Backpackers', 'e.g. Hanoi Backpackers')
                ],
                activities: [
                    I('halong', '🚢', 300, 'pp', 'שייט יום במפרץ הא לונג', 'Ha Long Bay day cruise', 'כולל הסעה מהאנוי וארוחת צהריים', 'Transfer from Hanoi and lunch included'),
                    I('oldquarter', '🚶', 0, 'free', 'סיור עצמאי ברובע העתיק', 'Self-guided Old Quarter walk', 'האנוי — סמטאות, שווקים ואגם הואן קיאם', 'Hanoi — alleys, markets and Hoan Kiem Lake'),
                    I('scooterfood', '🛵', 200, 'pp', 'סיור אוכל רחוב על קטנוע', 'Street-food tour by scooter', 'עם נהג מקומי', 'With a local driver'),
                    I('cooking', '🍜', 150, 'pp', 'סדנת בישול וייטנאמי', 'Vietnamese cooking class', 'פו ואגרולים טריים', 'Pho and fresh spring rolls'),
                    I('hoian', '🏮', 20, 'pp', 'העיר העתיקה של הוי אן', 'Hoi An Old Town', 'פנסים, חייטים ונהר', 'Lanterns, tailors and the river'),
                    I('mekong', '🛶', 200, 'pp', 'סיור יום בדלתת המקונג', 'Mekong Delta day tour', 'יציאה מהו צ׳י מין סיטי', 'From Ho Chi Minh City'),
                    I('cuchi', '🕳️', 150, 'pp', 'מנהרות קו צ׳י', 'Cu Chi Tunnels', 'חצי יום, יציאה מהו צ׳י מין סיטי', 'Half a day from Ho Chi Minh City')
                ],
                food: [
                    I('buncha', '🍜', 20, 'pp', 'בון צ׳ה במסעדת הואנג ליין', 'Bún chả at Hương Liên', 'המסעדה שבה אכל אובמה, האנוי', 'Where Obama ate, Hanoi'),
                    I('streetdinner', '🥖', 30, 'pp', 'ערב אוכל רחוב', 'Street-food dinner', 'פו, באן מי ועוד', 'Pho, bánh mì and more'),
                    I('finedining', '🍽️', 350, 'pp', 'ארוחה צרפתית-וייטנאמית יוקרתית', 'French-Vietnamese fine dining', 'לערב מיוחד', 'For a special night', FINE)
                ],
                transport: [
                    I('transfer', '🚐', 70, 'veh', 'הסעה פרטית — שדה התעופה', 'Private airport transfer', TRANSFER_D[0], TRANSFER_D[1]),
                    I('flight', '✈️', 350, 'pp', 'טיסת פנים', 'Domestic flight', 'למשל האנוי ↔ דה נאנג או הו צ׳י מין סיטי', 'e.g. Hanoi ↔ Da Nang or Ho Chi Minh City'),
                    I('grab', '🚕', 15, 'veh', 'נסיעת Grab בעיר', 'Grab ride in town', 'אפליקציית הסעות מקומית', 'Local ride-hailing app')
                ]
            }
        }
    };
})();
