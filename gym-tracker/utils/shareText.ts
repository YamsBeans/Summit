import { Platform, Share } from "react-native";
import { showAlert } from "@/utils/alert";
import { logError } from "@/utils/log";

/**
 * Share a workout as text. Browsers without the Web Share API (desktop
 * Firefox, many desktop Chromes) reject Share.share, which left the Share
 * button doing nothing; there the text is copied to the clipboard instead.
 */
export async function shareText(message: string, where: string): Promise<void> {
  try {
    await Share.share({ message });
    return;
  } catch (e: any) {
    // The user closed the browser's share sheet: not an error.
    if (e?.name === "AbortError") return;
    logError(where, e);
  }
  if (Platform.OS === "web" && typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(message);
      showAlert("Copied", "Workout copied to the clipboard. Paste it anywhere to share.");
      return;
    } catch (e) {
      logError(`${where}.clipboard`, e);
    }
  }
  showAlert("Can't Share", "Sharing isn't available here.");
}
