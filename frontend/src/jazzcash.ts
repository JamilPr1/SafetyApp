import { Linking, Platform, Share } from "react-native";

// JazzCash opens from these addresses. It does not accept a recipient number in the link,
// so the number is copied and shown on the pay step for the person to paste.
const JAZZ_APP = "jazzcash://";
const JAZZ_ANDROID = "intent://deeplink#Intent;scheme=jazzcash;package=com.techlogix.mobilinkcustomer;end";

async function copyText(value: string) {
  const clip = globalThis.navigator?.clipboard;
  if (clip?.writeText) {
    try {
      await clip.writeText(value);
    } catch {
      // The pay step still shows the number.
    }
  }
}

export async function openJazzCash(number: string, amount: number, code: string) {
  await copyText(number);
  const url = Platform.OS === "android" ? JAZZ_ANDROID : JAZZ_APP;
  if (Platform.OS === "web") {
    const open = (globalThis as { open?: (url: string, target: string, features: string) => void }).open;
    open?.(JAZZ_APP, "_blank", "noopener,noreferrer");
    return;
  }
  try {
    await Linking.openURL(url);
  } catch {
    await Share.share({ message: `${number}\nRs ${amount}\n${code}` });
  }
}
