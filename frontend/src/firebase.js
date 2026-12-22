import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";

const firebaseConfig = {
  apiKey: "AIzaSyBnGLjmgg8r6WMjSYMRRdbaWorO2m8T3M8",
  authDomain: "biz-chat-35da8.firebaseapp.com",
  projectId: "biz-chat-35da8",
  storageBucket: "biz-chat-35da8.firebasestorage.app",
  messagingSenderId: "142927473606",
  appId: "1:142927473606:web:edc6abd94d07ae432a20c7",
  measurementId: "G-K26H1WMPCW"
};

const app = initializeApp(firebaseConfig);

export const auth = getAuth(app);