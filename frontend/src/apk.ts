import { Linking, Platform } from "react-native";

/** The installed build. A same-origin copy is used when the site hosts the file, so the saved name is this. */
export const APK_NAME = "Arfa Safety App.apk";
export const APK_REMOTE =
  "https://expo.dev/artifacts/eas/VoiZho_Misx-Wa84bfSoSffZxHg58sxR73gqF0yXMmU.apk";

function saveBlob(blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = APK_NAME;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function downloadApk() {
  if (Platform.OS === "web" && typeof document !== "undefined") {
    const local = `/${encodeURIComponent(APK_NAME)}`;
    try {
      const res = await fetch(local);
      if (res.ok) {
        saveBlob(await res.blob());
        return;
      }
    } catch {
      /* the file is not on this site yet */
    }
    const a = document.createElement("a");
    a.href = APK_REMOTE;
    a.download = APK_NAME;
    a.rel = "noopener";
    a.target = "_blank";
    document.body.appendChild(a);
    a.click();
    a.remove();
    return;
  }
  Linking.openURL(APK_REMOTE).catch(() => {});
}
