import React, { useState } from "react";
import { Pressable, SafeAreaView, StyleSheet, Text, View } from "react-native";
import { BookingScreen } from "./src/screens/BookingScreen";
import { ScorerConsoleScreen } from "./src/screens/ScorerConsoleScreen";
import { SpectatorScreen } from "./src/screens/SpectatorScreen";
import { TournamentsScreen } from "./src/screens/TournamentsScreen";

type ScreenKey = "scorer" | "spectator" | "booking" | "tournaments";

export default function App() {
  const [screen, setScreen] = useState<ScreenKey>("scorer");

  return (
    <SafeAreaView style={styles.root}>
      <View style={styles.header}>
        <Text style={styles.brand}>DPS CricOps</Text>
        <View style={styles.tabs}>
          {(["scorer", "spectator", "booking", "tournaments"] as ScreenKey[]).map((key) => (
            <Pressable
              key={key}
              onPress={() => setScreen(key)}
              style={[styles.tab, screen === key && styles.tabActive]}
            >
              <Text style={styles.tabText}>{key.toUpperCase()}</Text>
            </Pressable>
          ))}
        </View>
      </View>
      {screen === "scorer" && <ScorerConsoleScreen />}
      {screen === "spectator" && <SpectatorScreen />}
      {screen === "booking" && <BookingScreen />}
      {screen === "tournaments" && <TournamentsScreen />}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: "#0b1120" },
  header: { padding: 14, borderBottomWidth: 1, borderBottomColor: "#243352" },
  brand: { color: "#eef2ff", fontSize: 18, fontWeight: "900", marginBottom: 8 },
  tabs: { flexDirection: "row", gap: 6, flexWrap: "wrap" },
  tab: { paddingHorizontal: 10, paddingVertical: 6, borderRadius: 8, backgroundColor: "#18233c" },
  tabActive: { backgroundColor: "#22c55e" },
  tabText: { color: "#eef2ff", fontWeight: "700", fontSize: 11 },
});
