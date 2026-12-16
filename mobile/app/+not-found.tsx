import { Link, Stack } from "expo-router";
import { StyleSheet, Text, View } from "react-native";
import { Colors, Fonts } from "@/constants/theme";

export default function NotFoundScreen() {
  return (
    <>
      <Stack.Screen options={{ title: "Not Found" }} />
      <View style={styles.container}>
        <Text style={styles.title}>This screen doesn&apos;t exist.</Text>
        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>Return to Kitchen Library →</Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    padding: 24,
    backgroundColor: Colors.parchment,
  },
  title: {
    fontFamily: Fonts.serif,
    fontSize: 20,
    fontWeight: "700",
    color: Colors.ink,
  },
  link: {
    marginTop: 14,
    paddingVertical: 10,
  },
  linkText: {
    fontSize: 14,
    fontWeight: "600",
    color: Colors.terracotta,
  },
});
