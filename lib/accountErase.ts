import { collection, deleteDoc, doc, getDocsFromServer, serverTimestamp, setDoc } from "firebase/firestore";
import { deleteUser, type User } from "firebase/auth";
import { eraseAccount } from "@planr/core/lib/legal";
import { db } from "@/lib/firebase";

/** Delete everything PlanR's cloud holds for this account, then its sign-in. Needs a sign-in from the last few minutes. */
export async function eraseCloudAccount(user: User): Promise<void> {
  const store = db;
  if (!store) throw new Error("Firestore not initialized");
  const mark = doc(store, "deletedAccounts", user.uid);
  await eraseAccount({
    markDeleted: () => setDoc(mark, { deletedAt: serverTimestamp() }),
    unmarkDeleted: () => deleteDoc(mark),
    emptyCollection: async (name) => {
      // From the server, never the cache: an empty offline cache must fail here,
      // not pass as "nothing to delete".
      const snaps = await getDocsFromServer(collection(store, "users", user.uid, name));
      await Promise.all(snaps.docs.map((d) => deleteDoc(d.ref)));
    },
    deleteSignIn: () => deleteUser(user),
  });
}
