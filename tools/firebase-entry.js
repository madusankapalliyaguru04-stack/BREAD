/* Source of js/vendor/firebase.js. Rebuild (only when updating Firebase):
     npm i firebase esbuild
     npx esbuild tools/firebase-entry.js --bundle --minify --format=iife --global-name=FB --target=es2019 --outfile=js/vendor/firebase.js */
export { initializeApp } from 'firebase/app';
export {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, connectAuthEmulator,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  sendPasswordResetEmail, signOut
} from 'firebase/auth';
export {
  initializeFirestore, connectFirestoreEmulator, collection, doc, query, where, onSnapshot,
  setDoc, updateDoc, deleteDoc, getDocs, getDocFromServer, writeBatch
} from 'firebase/firestore';
