import { initializeApp } from "firebase/app";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyCNFmruCudmTlxwF-hgagi6Iyj2DNBnwus",
  authDomain: "solar-setup-tracker.firebaseapp.com",
  projectId: "solar-setup-tracker",
  storageBucket: "solar-setup-tracker.firebasestorage.app",
  messagingSenderId: "1024195371884",
  appId: "1:1024195371884:web:4ea90ac5102e1648b18949",
};

const app = initializeApp(firebaseConfig);

export const db = getFirestore(app);