import { useState } from "react";
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useRouter } from "expo-router";
import { api } from "@/lib/api";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

export default function AuthScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<"register" | "login">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function handleSubmit() {
    setError("");
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError("Enter your email and password.");
      return;
    }
    if (tab === "register" && password.length < 6) {
      setError("Password must be at least 6 characters.");
      return;
    }

    setBusy(true);
    try {
      if (tab === "register") {
        await api.register(cleanEmail, password, displayName.trim());
      } else {
        await api.login(cleanEmail, password);
      }
      router.replace("/(tabs)");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not sign in. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView
      style={styles.screen}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
    >
      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
      >
        <View style={styles.brandBlock}>
          <View style={styles.logoWrap}>
            <Image
              source={require("@/assets/images/icon.png")}
              style={styles.logo}
              resizeMode="cover"
            />
          </View>
          <Text style={styles.appTitle}>ForkLab</Text>
          <Text style={styles.tagline}>Your kitchen notebook &amp; daily macros</Text>
        </View>

        <View style={styles.card}>
          <View style={styles.segmentRow}>
            <Pressable
              style={[styles.segmentBtn, tab === "login" && styles.segmentActive]}
              onPress={() => {
                setTab("login");
                setError("");
              }}
            >
              <Text style={[styles.segmentText, tab === "login" && styles.segmentTextActive]}>
                Sign In
              </Text>
            </Pressable>
            <Pressable
              style={[styles.segmentBtn, tab === "register" && styles.segmentActive]}
              onPress={() => {
                setTab("register");
                setError("");
              }}
            >
              <Text style={[styles.segmentText, tab === "register" && styles.segmentTextActive]}>
                Create Account
              </Text>
            </Pressable>
          </View>

          {error ? (
            <View style={styles.errorBox}>
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          {tab === "register" ? (
            <View style={styles.field}>
              <Text style={styles.label}>Name</Text>
              <TextInput
                style={styles.input}
                placeholder="Your name"
                placeholderTextColor={Colors.inkMuted}
                value={displayName}
                onChangeText={setDisplayName}
                autoCapitalize="words"
                returnKeyType="next"
              />
            </View>
          ) : null}

          <View style={styles.field}>
            <Text style={styles.label}>Email</Text>
            <TextInput
              style={styles.input}
              placeholder="you@example.com"
              placeholderTextColor={Colors.inkMuted}
              value={email}
              onChangeText={setEmail}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              returnKeyType="next"
            />
          </View>

          <View style={styles.field}>
            <Text style={styles.label}>Password</Text>
            <TextInput
              style={styles.input}
              placeholder={tab === "register" ? "At least 6 characters" : "Enter password"}
              placeholderTextColor={Colors.inkMuted}
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              returnKeyType="done"
              onSubmitEditing={handleSubmit}
            />
          </View>

          <Pressable
            style={({ pressed }) => [
              styles.primaryBtn,
              (busy || pressed) && { opacity: 0.85 },
            ]}
            onPress={handleSubmit}
            disabled={busy}
          >
            {busy ? (
              <ActivityIndicator color={Colors.white} />
            ) : (
              <Text style={styles.primaryBtnText}>
                {tab === "register" ? "Create Account" : "Sign In"}
              </Text>
            )}
          </Pressable>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.parchment,
  },
  content: {
    flexGrow: 1,
    justifyContent: "center",
    paddingHorizontal: 22,
    paddingVertical: 36,
    gap: 24,
  },
  brandBlock: {
    alignItems: "center",
    gap: 8,
  },
  logoWrap: {
    width: 76,
    height: 76,
    borderRadius: 20,
    ...CardShadow,
  },
  logo: {
    width: 76,
    height: 76,
    borderRadius: 20,
  },
  appTitle: {
    fontFamily: Fonts.serif,
    fontSize: 32,
    fontWeight: "700",
    color: Colors.ink,
    marginTop: 4,
  },
  tagline: {
    fontSize: 15,
    color: Colors.inkSecondary,
    textAlign: "center",
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 20,
    gap: 14,
    ...CardShadow,
  },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    padding: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 9,
    alignItems: "center",
  },
  segmentActive: {
    backgroundColor: Colors.surface,
  },
  segmentText: {
    fontSize: 14,
    fontWeight: "700",
    color: Colors.inkSecondary,
  },
  segmentTextActive: {
    color: Colors.ink,
  },
  errorBox: {
    backgroundColor: Colors.crimsonSoft,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
  },
  errorText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.crimson,
  },
  field: {
    gap: 5,
  },
  label: {
    fontSize: 12,
    fontWeight: "700",
    color: Colors.inkSecondary,
  },
  input: {
    backgroundColor: Colors.parchment,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 14,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.ink,
  },
  primaryBtn: {
    marginTop: 4,
    backgroundColor: Colors.terracotta,
    paddingVertical: 15,
    borderRadius: 14,
    alignItems: "center",
  },
  primaryBtnText: {
    color: Colors.white,
    fontSize: 16,
    fontWeight: "700",
  },
});
