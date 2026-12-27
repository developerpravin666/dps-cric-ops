import React from "react";
import { StyleSheet, Text, View } from "react-native";

export function TournamentsScreen() {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>Monsoon Corporate T20 Cup</Text>
      <Text style={styles.meta}>1. Royal Strikers — 6 pts (NRR +1.425)</Text>
      <Text style={styles.meta}>2. Thunder XI — 6 pts (NRR +0.882)</Text>
      <Text style={styles.meta}>3. Spartans CC — 4 pts (NRR -0.215)</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { margin: 16, padding: 18, borderRadius: 14, backgroundColor: "#111a2e", borderWidth: 1, borderColor: "#243352" },
  title: { color: "#eef2ff", fontSize: 18, fontWeight: "800", marginBottom: 8 },
  meta: { color: "#cbd5e1", fontSize: 14, marginTop: 6 },
});
