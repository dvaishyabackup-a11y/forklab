import type { ImageSourcePropType } from "react-native";

const BUILTIN_PHOTOS: Record<string, ImageSourcePropType> = {
  "builtin:paneer": require("@/assets/images/dish-paneer.jpg"),
  "builtin:tikka": require("@/assets/images/dish-tikka.jpg"),
};

export function resolveDishPhoto(photoUri?: string | null): ImageSourcePropType | null {
  if (!photoUri) return null;
  if (BUILTIN_PHOTOS[photoUri]) return BUILTIN_PHOTOS[photoUri];
  return { uri: photoUri };
}
