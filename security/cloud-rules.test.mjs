/**
 * Two real accounts against the real rules engine. Needs the Firebase emulators (Java 21):
 *   npx firebase-tools emulators:exec --project demo-hobbay "node --test security/cloud-rules.test.mjs"
 */
import assert from 'node:assert/strict'
import { before, test, after } from 'node:test'
import { initializeApp, deleteApp } from 'firebase/app'
import { connectAuthEmulator, getAuth, GoogleAuthProvider, signInWithCredential } from 'firebase/auth'
import { collection, connectFirestoreEmulator, deleteDoc, doc, getDoc, getDocs, getFirestore, setDoc, terminate, updateDoc, writeBatch } from 'firebase/firestore'
import { connectStorageEmulator, deleteObject, getDownloadURL, getMetadata, getStorage, list, ref, updateMetadata, uploadBytes } from 'firebase/storage'

const make = async (who) => {
  const app = initializeApp({ apiKey: 'test', projectId: 'demo-hobbay', storageBucket: 'demo-hobbay.appspot.com' }, who)
  const auth = getAuth(app), db = getFirestore(app), st = getStorage(app); st.maxOperationRetryTime = st.maxUploadRetryTime = 4000
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true }); connectFirestoreEmulator(db, '127.0.0.1', 8085); connectStorageEmulator(st, '127.0.0.1', 9199)
  const uid = who === 'guest' ? null : (await signInWithCredential(auth, GoogleAuthProvider.credential(JSON.stringify({ sub: `${who}-${Date.now()}`, email: `${who}@example.test`, email_verified: true })))).user.uid
  return { app, db, st, uid }
}
const denied = (p) => assert.rejects(p, (e) => ['storage/unauthorized', 'storage/unauthenticated', 'permission-denied'].includes(e.code) || assert.fail(`expected a refusal, got ${e.code}: ${e.message}`))
const ID = 'photo-0000-0000-0001', PNG = new Uint8Array(500).fill(7)
const meta = (uid, type = 'image/png') => ({ contentType: type, customMetadata: { ownerUid: uid } })
const at = (u, uid, dir = 'photos', id = ID) => ref(u.st, `users/${uid}/cloud/${dir}/${id}`)
const row = (uid, o = {}) => ({ id: ID, ownerUid: uid, name: 'a.png', path: `users/${uid}/cloud/photos/${ID}`, thumbPath: null, kind: 'photo', mime: 'image/png', size: 500, albumIds: [], uploadedAt: 1, ...o })
let A, B, G
before(async () => { [A, B, G] = await Promise.all(['alice', 'bob', 'guest'].map(make)); assert.notEqual(A.uid, B.uid); await uploadBytes(at(A, A.uid), PNG, meta(A.uid)); await setDoc(doc(A.db, 'users', A.uid, 'cloudFiles', ID), row(A.uid)) })
after(async () => { for (const x of [A, B, G]) { await terminate(x.db); await deleteApp(x.app) } })

test('the owner can read, list, relabel and delete their own file', async () => {
  assert.equal((await getMetadata(at(A, A.uid))).size, 500); assert.match(await getDownloadURL(at(A, A.uid)), /^http/); await list(ref(A.st, `users/${A.uid}/cloud/photos`), { maxResults: 1 })
  await updateMetadata(at(A, A.uid), { contentDisposition: 'attachment; filename="b.png"' })
  const two = at(A, A.uid, 'photos', 'photo-0000-0000-0002'); await uploadBytes(two, PNG, meta(A.uid)); await deleteObject(two)
})
test('nobody signed in: nothing works', async () => {
  await denied(getMetadata(at(G, A.uid))); await denied(getDownloadURL(at(G, A.uid))); await denied(list(ref(G.st, `users/${A.uid}/cloud/photos`))); await denied(uploadBytes(at(G, A.uid, 'photos', 'photo-0000-0000-0003'), PNG, meta(A.uid))); await denied(deleteObject(at(G, A.uid)))
  await denied(getDoc(doc(G.db, 'users', A.uid, 'cloudFiles', ID))); await denied(getDocs(collection(G.db, 'users', A.uid, 'cloudFiles')))
})
test('another account can’t see, fetch, list, change, replace or delete a file', async () => {
  await denied(getMetadata(at(B, A.uid))); await denied(getDownloadURL(at(B, A.uid))); await denied(list(ref(B.st, `users/${A.uid}/cloud/photos`))); await denied(updateMetadata(at(B, A.uid), { contentDisposition: 'inline' }))
  await denied(uploadBytes(at(B, A.uid), PNG, meta(B.uid))); await denied(uploadBytes(at(B, A.uid, 'photos', 'photo-0000-0000-0004'), PNG, meta(A.uid))); await denied(deleteObject(at(B, A.uid)))
  assert.equal((await getMetadata(at(A, A.uid))).size, 500)
})
test('another account can’t read, add, change or delete records', async () => {
  const d = doc(B.db, 'users', A.uid, 'cloudFiles', ID)
  await denied(getDoc(d)); await denied(getDocs(collection(B.db, 'users', A.uid, 'cloudFiles'))); await denied(getDocs(collection(B.db, 'users', A.uid, 'cloudFolders'))); await denied(updateDoc(d, { name: 'x' })); await denied(deleteDoc(d)); await denied(setDoc(doc(B.db, 'users', A.uid, 'cloudFiles', 'photo-0000-0000-0005'), row(A.uid, { id: 'photo-0000-0000-0005' })))
})
test('types that are not allowed, or in the wrong place, are refused', async () => {
  for (const [dir, type] of [['photos', 'image/svg+xml'], ['photos', 'text/html'], ['photos', 'video/mp4'], ['videos', 'image/png'], ['videos', 'application/x-msdownload'], ['files', 'text/html'], ['files', 'application/x-msdownload'], ['files', 'application/javascript'], ['thumbnails', 'image/svg+xml']]) await denied(uploadBytes(at(A, A.uid, dir, 'photo-0000-0000-0006'), PNG, meta(A.uid, type)))
})
test('too large, empty, or without its owner is refused', async () => {
  await denied(uploadBytes(at(A, A.uid, 'thumbnails', 'photo-0000-0000-0007'), new Uint8Array(1024 * 1024 + 1), meta(A.uid)))
  await denied(uploadBytes(at(A, A.uid, 'photos', 'photo-0000-0000-0007'), new Uint8Array(100 * 1024 * 1024 + 1), meta(A.uid)))
  await denied(uploadBytes(at(A, A.uid, 'photos', 'photo-0000-0000-0008'), new Uint8Array(0), meta(A.uid)))
  await denied(uploadBytes(at(A, A.uid, 'photos', 'photo-0000-0000-0009'), PNG, { contentType: 'image/png' })); await denied(uploadBytes(at(A, A.uid, 'photos', 'photo-0000-0000-0009'), PNG, meta(B.uid)))
})
test('paths outside the plan are refused, even one’s own', async () => {
  for (const p of ['x.png', `users/${A.uid}/x.png`, `users/${A.uid}/cloud/x.png`, `users/${A.uid}/cloud/other/photo-0000-0000-0001`, `users/${A.uid}/cloud/photos/short`, `users/${A.uid}/cloud/photos/bad name with spaces!`, `users/${A.uid}/cloud/photos/${ID}/deeper`]) await denied(uploadBytes(ref(A.st, p), PNG, meta(A.uid)))
})
test('a stored file is never overwritten', () => denied(uploadBytes(at(A, A.uid), new Uint8Array(500).fill(9), meta(A.uid))))
test('a record must name its owner and its own file, and those never change', async () => {
  const d = (id) => doc(A.db, 'users', A.uid, 'cloudFiles', id), id = 'photo-0000-0000-0010', good = row(A.uid, { id, path: `users/${A.uid}/cloud/photos/${id}` })
  await denied(setDoc(d(id), { ...good, ownerUid: B.uid })); await denied(setDoc(d(id), { ...good, path: `users/${B.uid}/cloud/photos/${id}` })); await denied(setDoc(d(id), { ...good, kind: 'app' })); await denied(setDoc(d(id), { ...good, name: '' })); const { ownerUid: _, ...none } = good; await denied(setDoc(d(id), none))
  await setDoc(d(id), good); await updateDoc(d(id), { favourite: true, name: 'b.png' }); await denied(updateDoc(d(id), { size: 1 })); await denied(updateDoc(d(id), { ownerUid: B.uid })); await denied(updateDoc(d(id), { path: `users/${B.uid}/cloud/photos/${id}` })); await deleteDoc(d(id))
})
test('what Hobbay already keeps still works, for its owner only', async () => {
  const mine = doc(A.db, 'users', A.uid, 'music', 'song'); await setDoc(mine, { v: 1 }); await setDoc(doc(A.db, 'users', A.uid, 'meta', 'manifest'), { chunks: {} }); assert.equal((await getDoc(mine)).data().v, 1)
  const b = writeBatch(A.db); b.set(doc(A.db, 'users', A.uid, 'data', 'x__0'), { json: '' }); await b.commit(); await denied(getDoc(doc(B.db, 'users', A.uid, 'music', 'song'))); await denied(getDocs(collection(B.db, 'users', A.uid, 'data')))
})
