import React from "react";
import { StyleSheet, Text, View } from "react-native";

export function BookingScreen() {
  return (
    <View style={styles.card}>
      <Text style={styles.title}>DPS Turf Arena A</Text>
      <Text style={styles.meta}>08:00 AM – 10:00 AM • INR 3,600 • Available</Text>
      <Text style={styles.meta}>04:00 PM – 06:00 PM • INR 3,600 • Available</Text>
      <Text style={styles.hint}>Slots use atomic 10-minute holds + WhatsApp/FCM reminders.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { margin: 16, padding: 18, borderRadius: 14, backgroundColor: "#111a2e", borderWidth: 1, borderColor: "#243352" },
  title: { color: "#eef2ff", fontSize: 18, fontWeight: "800", marginBottom: 8 },
  meta: { color: "#cbd5e1", fontSize: 14, marginTop: 6 },
  hint: { color: "#94a3b8", fontSize: 12, marginTop: 12 },
});
