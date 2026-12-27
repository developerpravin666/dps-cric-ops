import React from "react";
import { StyleSheet, Text, View } from "react-native";

export function SpectatorScreen() {
  return (
    <View style={styles.card}>
      <Text style={styles.badge}>LIVE SPECTATOR FEED (SSE)</Text>
      <Text style={styles.title}>Royal Strikers vs Thunder XI</Text>
      <Text style={styles.score}>124/3 (14.2/20)</Text>
      <Text style={styles.meta}>Need 41 runs from 34 balls • CRR 8.65 • RRR 7.24</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { margin: 16, padding: 18, borderRadius: 14, backgroundColor: "#111a2e", borderWidth: 1, borderColor: "#243352" },
  badge: { color: "#86efac", fontSize: 11, fontWeight: "700" },
  title: { color: "#eef2ff", fontSize: 18, fontWeight: "800", marginTop: 6 },
  score: { color: "#eef2ff", fontSize: 32, fontWeight: "900", marginTop: 4 },
  meta: { color: "#94a3b8", fontSize: 13, marginTop: 6 },
});
