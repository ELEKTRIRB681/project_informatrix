/*
1. Firebase Console -> Add project.
2. Build -> Authentication -> Sign-in method -> Email/Password.
3. Build -> Realtime Database -> Create database -> test mode for development.
4. Copy Web app config values below.
5. Before release, close database rules and grant access using firebase-rules.json.
*/
window.FIREBASE_CONFIG = {
  apiKey: "YOUR_FIREBASE_API_KEY",
  authDomain: "YOUR_PROJECT.firebaseapp.com",
  databaseURL: "https://YOUR_PROJECT-default-rtdb.firebaseio.com",
  projectId: "YOUR_PROJECT",
  storageBucket: "YOUR_PROJECT.appspot.com",
  messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
  appId: "YOUR_APP_ID",
};
