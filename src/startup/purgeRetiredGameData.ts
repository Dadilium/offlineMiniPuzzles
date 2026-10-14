import AsyncStorage from '@react-native-async-storage/async-storage';
import { isRetiredGameKey } from '../state/retiredGames';

/** Deletes whatever a retired game left in storage. Cheap no-op once done. */
export async function purgeRetiredGameData(): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys()).filter(isRetiredGameKey);
  if (keys.length > 0) await AsyncStorage.multiRemove(keys);
}
