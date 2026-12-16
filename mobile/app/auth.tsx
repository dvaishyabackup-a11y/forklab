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
import { Ionicons } from "@expo/vector-icons";
import { api } from "@/lib/api";
import { CardShadow, Colors, Fonts } from "@/constants/theme";

export default function AuthScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<"register" | "login">("login");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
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
        <View style={styles.mainBlock}>
          <View style={styles.brandBlock}>
            <View style={styles.logoWrap}>
              <Image
                source={require("@/assets/images/icon.png")}
                style={styles.logo}
                resizeMode="cover"
              />
            </View>
            <Text style={styles.appTitle}>ForkLab</Text>
            <Text style={styles.tagline}>Where your recipes evolve.</Text>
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

            {tab === "register" ? (
              <View style={styles.field}>
                <Text style={styles.label}>Name</Text>
                <View style={styles.inputWrap}>
                  <Ionicons name="person-outline" size={17} color={Colors.inkMuted} />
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
              </View>
            ) : null}

            <View style={styles.field}>
              <Text style={styles.label}>Email</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="mail-outline" size={17} color={Colors.inkMuted} />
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
            </View>

            <View style={styles.field}>
              <Text style={styles.label}>Password</Text>
              <View style={styles.inputWrap}>
                <Ionicons name="lock-closed-outline" size={17} color={Colors.inkMuted} />
                <TextInput
                  style={styles.input}
                  placeholder={tab === "register" ? "At least 6 characters" : "Enter password"}
                  placeholderTextColor={Colors.inkMuted}
                  value={password}
                  onChangeText={setPassword}
                  secureTextEntry={!showPassword}
                  returnKeyType="done"
                  onSubmitEditing={handleSubmit}
                />
                <Pressable
                  onPress={() => setShowPassword((v) => !v)}
                  hitSlop={10}
                  accessibilityLabel={showPassword ? "Hide password" : "Show password"}
                >
                  <Ionicons
                    name={showPassword ? "eye-off-outline" : "eye-outline"}
                    size={18}
                    color={Colors.inkMuted}
                  />
                </Pressable>
              </View>
            </View>

            {error ? (
              <View style={styles.errorBox}>
                <Ionicons name="alert-circle-outline" size={16} color={Colors.crimson} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            ) : null}

            <Pressable
              style={[styles.primaryBtn, busy && { opacity: 0.7 }]}
              onPress={handleSubmit}
              disabled={busy}
            >
              {busy ? (
                <ActivityIndicator color={Colors.white} size="small" />
              ) : (
                <Text style={styles.primaryBtnText}>
                  {tab === "register" ? "Create Account" : "Sign In"}
                </Text>
              )}
            </Pressable>
          </View>
        </View>

        <Text style={styles.footerNote}>Private culinary notebook synced to your account</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: Colors.bg,
  },
  content: {
    flexGrow: 1,
    justifyContent: "space-between",
    paddingHorizontal: 22,
    paddingTop: 56,
    paddingBottom: 28,
  },
  mainBlock: {
    flex: 1,
    justifyContent: "center",
  },
  brandBlock: {
    alignItems: "center",
    marginBottom: 28,
  },
  logoWrap: {
    width: 72,
    height: 72,
    borderRadius: 20,
    padding: 8,
    marginBottom: 14,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    alignItems: "center",
    justifyContent: "center",
    ...CardShadow,
  },
  logo: {
    width: 54,
    height: 54,
    borderRadius: 13,
  },
  appTitle: {
    fontFamily: Fonts.sans,
    fontSize: 28,
    fontWeight: "800",
    color: Colors.ink,
    letterSpacing: -0.6,
  },
  tagline: {
    fontSize: 14,
    color: Colors.inkSecondary,
    marginTop: 5,
    fontWeight: "500",
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: Colors.borderSoft,
    padding: 20,
    gap: 15,
    ...CardShadow,
  },
  segmentRow: {
    flexDirection: "row",
    backgroundColor: Colors.subtle,
    borderRadius: 12,
    padding: 4,
    gap: 4,
  },
  segmentBtn: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 9,
    alignItems: "center",
  },
  segmentActive: {
    backgroundColor: Colors.surface,
    ...CardShadow,
  },
  segmentText: {
    fontSize: 13,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  segmentTextActive: {
    color: Colors.ink,
    fontWeight: "700",
  },
  field: {
    gap: 6,
  },
  label: {
    fontSize: 12,
    fontWeight: "600",
    color: Colors.inkSecondary,
  },
  inputWrap: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.borderStrong,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: Platform.OS === "ios" ? 12 : 4,
  },
  input: {
    flex: 1,
    fontSize: 15,
    color: Colors.ink,
    paddingVertical: Platform.OS === "ios" ? 0 : 8,
  },
  errorBox: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    backgroundColor: Colors.crimsonSoft,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  errorText: {
    flex: 1,
    fontSize: 13,
    color: Colors.crimson,
    fontWeight: "600",
  },
  primaryBtn: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
    marginTop: 4,
  },
  primaryBtnText: {
    color: Colors.white,
    fontSize: 15,
    fontWeight: "700",
  },
  footerNote: {
    textAlign: "center",
    fontSize: 12,
    color: Colors.inkMuted,
    marginTop: 24,
  },
});
