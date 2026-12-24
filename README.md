# סקירת משחקים

אפליקציית טלפון (PWA) שמושכת משחקים שהסתיימו מהממשק הציבורי של chess.com ומנתחת כל מהלך עם Stockfish במכשיר עצמו.
אין שרת ואין סיסמה. שם המשתמש והסקירות נשמרים רק בדפדפן.

- `app/` – האתר עצמו, קבצים סטטיים בלי שלב בנייה. מתאים לכל אחסון סטטי ב-HTTPS.
- `npm start` – הרצה מקומית ב-http://localhost:8780
- `npm test` – בדיקות הסיווג, הדיוק וההסברים
- `tools/build-book.mjs` – בניית ספר הפתיחות מ-[lichess-org/chess-openings](https://github.com/lichess-org/chess-openings) (CC0)
- `tools/make-pieces.mjs` – ציור הכלים המקוריים של האפליקציה (`app/pieces.svg`). הצלילים נוצרים בקוד, ב-`app/js/sound.js`
- `tools/fit.mjs` – כיול נוסחת הדיוק מול ציונים שפורסמו ב-chess.com

הסקירה המהירה משתמשת ב-Stockfish 19 Lite, והניתוח המלא ב-Stockfish 19 המלא (99MB), שיורד פעם אחת ונשמר במכשיר (`app/js/strong.js`). אם הוא לא עולה, הגרסה הקלה ממשיכה.

משחק חדש מזוהה בכל חזרה לאפליקציה ומקבל קודם סקירה מהירה (`QUICK`), שמוחלפת ברקע בניתוח המלא.

אחרי שינוי בסיווג או בהסברים יש להעלות את `REVIEW_VERSION` ב-`app/js/engine.js`. סקירות שמורות מחושבות מחדש מנתוני המנוע השמורים, בלי ניתוח חוזר.

רכיבים: [Stockfish.js 19](https://github.com/nmrugg/stockfish.js) (GPL-3.0), chess.js (BSD-2-Clause), cm-chessboard (MIT). רישיונות המקור נמצאים ב-`app/vendor/`.
הפרויקט אינו קשור ל-chess.com.
