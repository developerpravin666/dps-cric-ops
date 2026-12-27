import React, { useRef, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { OfflineBallQueue } from "../lib/offlineQueue";
import type { DismissalType, ExtraType, OverBallBadge } from "../types";

const DISMISSALS: { key: DismissalType; label: string }[] = [
  { key: "BOWLED", label: "Bowled" },
  { key: "CAUGHT", label: "Caught" },
  { key: "LBW", label: "LBW" },
  { key: "RUN_OUT", label: "Run Out" },
  { key: "STUMPED", label: "Stumped" },
  { key: "HIT_WICKET", label: "Hit Wicket" },
  { key: "RETIRED_HURT", label: "Retired Hurt" },
  { key: "RETIRED_OUT", label: "Retired Out" },
  { key: "OBSTRUCTING_FIELD", label: "Obstructing Field" },
];

export function ScorerConsoleScreen() {
  const queueRef = useRef(new OfflineBallQueue());
  const [runs, setRuns] = useState(124);
  const [wickets, setWickets] = useState(3);
  const [legalBalls, setLegalBalls] = useState(86); // 14.2
  const [striker, setStriker] = useState("R. Sharma");
  const [nonStriker, setNonStriker] = useState("V. Iyer");
  const [bowler, setBowler] = useState("M. Siraj");
  const [isFreeHit, setIsFreeHit] = useState(false);
  const [pendingSync, setPendingSync] = useState(0);
  const [wicketModalOpen, setWicketModalOpen] = useState(false);
  const [moreModalOpen, setMoreModalOpen] = useState(false);
  const [overBadges, setOverBadges] = useState<OverBallBadge[]>([
    { client_event_id: "b1", label: "1", kind: "run" },
    { client_event_id: "b2", label: "4", kind: "four" },
  ]);

  const target = 165;
  const oversLimit = 20;
  const ballsPerOver = 6;
  const oversDisplay = `${Math.floor(legalBalls / ballsPerOver)}.${legalBalls % ballsPerOver}`;
  const crr = legalBalls > 0 ? (runs / (legalBalls / ballsPerOver)).toFixed(2) : "0.00";
  const remBalls = Math.max(0, oversLimit * ballsPerOver - legalBalls);
  const rrr = remBalls > 0 ? (Math.max(0, target - runs) / (remBalls / ballsPerOver)).toFixed(2) : "0.00";

  const recordBall = (
    runsOffBat: number,
    extraType: ExtraType = "NONE",
    extraRuns = 0,
    dismissal?: DismissalType,
    dismissedBatter?: string
  ) => {
    const isLegal = extraType !== "WIDE" && extraType !== "NO_BALL" && extraType !== "PENALTY";
    const isWicket = Boolean(dismissal && dismissal !== "RETIRED_HURT");
    const total = runsOffBat + extraRuns + (extraType === "WIDE" || extraType === "NO_BALL" ? 1 : 0);

    const queued = queueRef.current.enqueue({
      event_type: "DELIVERY",
      innings_number: 2,
      striker_id: striker,
      non_striker_id: nonStriker,
      bowler_id: bowler,
      runs_off_bat: runsOffBat,
      extra_type: extraType,
      extra_runs: extraRuns,
      is_wicket: isWicket,
      dismissal_type: dismissal ?? null,
      dismissed_batter_id: dismissedBatter ?? null,
    });

    setRuns((r) => r + total);
    if (isWicket) setWickets((w) => w + 1);
    if (isLegal) {
      setLegalBalls((b) => b + 1);
      setIsFreeHit(false);
    }
    if (extraType === "NO_BALL") setIsFreeHit(true);

    const label = isWicket
      ? "W"
      : extraType === "WIDE"
      ? "Wd"
      : extraType === "NO_BALL"
      ? "Nb"
      : extraType === "BYE"
      ? `${extraRuns}B`
      : extraType === "LEG_BYE"
      ? `${extraRuns}Lb`
      : String(runsOffBat);

    const kind: OverBallBadge["kind"] = isWicket
      ? "wicket"
      : extraType !== "NONE"
      ? "extra"
      : runsOffBat === 4
      ? "four"
      : runsOffBat === 6
      ? "six"
      : runsOffBat === 0
      ? "dot"
      : "run";

    setOverBadges((prev) => [...prev, { client_event_id: queued.client_event_id, label, kind }]);
    setPendingSync(queueRef.current.getPendingCount());

    if ((runsOffBat + extraRuns) % 2 === 1) {
      setStriker(nonStriker);
      setNonStriker(striker);
    }
  };

  const undoLastBall = () => {
    const removed = queueRef.current.popLastPending();
    if (!removed) return;
    setOverBadges((prev) => prev.filter((b) => b.client_event_id !== removed.client_event_id));
    setPendingSync(queueRef.current.getPendingCount());
  };

  const swapStrike = () => {
    const s = striker;
    setStriker(nonStriker);
    setNonStriker(s);
    setMoreModalOpen(false);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      {/* Top Score Bar */}
      <View style={styles.scoreCard}>
        <View style={styles.rowBetween}>
          <Text style={styles.liveTag}>
            LIVE • {isFreeHit ? "FREE HIT" : "INNINGS 2"}
          </Text>
          <Text style={styles.queueTag}>Offline Queue: {pendingSync}</Text>
        </View>
        <Text style={styles.scoreText}>
          {runs}/{wickets} <Text style={styles.oversText}>({oversDisplay}/{oversLimit})</Text>
        </Text>
        <Text style={styles.metaText}>
          CRR {crr} • RRR {rrr} • Target {target} • Need {Math.max(0, target - runs)} off {remBalls}
        </Text>
      </View>

      {/* Crease Card */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>At the Crease</Text>
        <Text style={styles.creaseText}>🏏 {striker} * (Striker)</Text>
        <Text style={styles.creaseSub}>{nonStriker} (Non-striker)</Text>
        <Text style={[styles.creaseSub, { marginTop: 6 }]}>🎯 Bowling: {bowler}</Text>
      </View>

      {/* Over Tracker Badges */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>This Over</Text>
        <View style={styles.badgeRow}>
          {overBadges.map((b) => (
            <View
              key={b.client_event_id}
              style={[
                styles.badge,
                b.kind === "four" && styles.badgeFour,
                b.kind === "six" && styles.badgeSix,
                b.kind === "wicket" && styles.badgeWicket,
                b.kind === "extra" && styles.badgeExtra,
              ]}
            >
              <Text style={styles.badgeText}>{b.label}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* Fast One-Tap Stumps Scorer Pad */}
      <View style={styles.card}>
        <Text style={styles.sectionTitle}>One-Tap Scorer Pad</Text>
        <View style={styles.padGrid}>
          {[0, 1, 2, 3, 4, 6].map((r) => (
            <Pressable key={r} style={styles.padBtn} onPress={() => recordBall(r)}>
              <Text style={styles.padBtnText}>{r}</Text>
            </Pressable>
          ))}
        </View>
        <View style={[styles.padGrid, { marginTop: 8 }]}>
          <Pressable style={styles.extraBtn} onPress={() => recordBall(0, "WIDE", 0)}>
            <Text style={styles.padBtnText}>WD</Text>
          </Pressable>
          <Pressable style={styles.extraBtn} onPress={() => recordBall(0, "NO_BALL", 0)}>
            <Text style={styles.padBtnText}>NB</Text>
          </Pressable>
          <Pressable style={styles.extraBtn} onPress={() => recordBall(0, "BYE", 1)}>
            <Text style={styles.padBtnText}>BYE</Text>
          </Pressable>
          <Pressable style={styles.extraBtn} onPress={() => recordBall(0, "LEG_BYE", 1)}>
            <Text style={styles.padBtnText}>LB</Text>
          </Pressable>
        </View>
        <View style={[styles.padGrid, { marginTop: 8 }]}>
          <Pressable style={styles.wicketBtn} onPress={() => setWicketModalOpen(true)}>
            <Text style={styles.padBtnText}>WICKET</Text>
          </Pressable>
          <Pressable style={styles.padBtn} onPress={undoLastBall}>
            <Text style={styles.padBtnText}>UNDO</Text>
          </Pressable>
          <Pressable style={styles.padBtn} onPress={() => setMoreModalOpen(true)}>
            <Text style={styles.padBtnText}>MORE</Text>
          </Pressable>
        </View>
      </View>

      {/* Wicket Modal */}
      <Modal visible={wicketModalOpen} transparent animationType="slide">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Select Dismissal Type</Text>
            {DISMISSALS.map((d) => (
              <Pressable
                key={d.key}
                style={styles.modalRow}
                onPress={() => {
                  recordBall(0, "NONE", 0, d.key, striker);
                  setWicketModalOpen(false);
                }}
              >
                <Text style={styles.padBtnText}>{d.label}</Text>
              </Pressable>
            ))}
            <Pressable style={styles.closeBtn} onPress={() => setWicketModalOpen(false)}>
              <Text style={styles.padBtnText}>Cancel</Text>
            </Pressable>
          </View>
        </View>
      </Modal>

      {/* More Actions Modal */}
      <Modal visible={moreModalOpen} transparent animationType="fade">
        <View style={styles.modalBackdrop}>
          <View style={styles.modalCard}>
            <Text style={styles.sectionTitle}>Match Actions</Text>
            <Pressable style={styles.modalRow} onPress={swapStrike}>
              <Text style={styles.padBtnText}>Swap Strike</Text>
            </Pressable>
            <Pressable
              style={styles.modalRow}
              onPress={() => {
                recordBall(0, "PENALTY", 5);
                setMoreModalOpen(false);
              }}
            >
              <Text style={styles.padBtnText}>+5 Penalty Runs</Text>
            </Pressable>
            <Pressable
              style={styles.modalRow}
              onPress={() => {
                setBowler((b) => (b === "M. Siraj" ? "A. Patel" : "M. Siraj"));
                setMoreModalOpen(false);
              }}
            >
              <Text style={styles.padBtnText}>Change Bowler</Text>
            </Pressable>
            <Pressable style={styles.closeBtn} onPress={() => setMoreModalOpen(false)}>
              <Text style={styles.padBtnText}>Close</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#0b1120" },
  content: { padding: 14, gap: 12 },
  scoreCard: {
    backgroundColor: "#102a24",
    borderColor: "#22c55e",
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
  },
  rowBetween: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  liveTag: { color: "#86efac", fontWeight: "700", fontSize: 12 },
  queueTag: { color: "#fde68a", fontWeight: "600", fontSize: 12 },
  scoreText: { color: "#eef2ff", fontSize: 34, fontWeight: "900", marginTop: 4 },
  oversText: { fontSize: 18, color: "#cbd5e1", fontWeight: "600" },
  metaText: { color: "#94a3b8", fontSize: 12, marginTop: 4 },
  card: { backgroundColor: "#111a2e", borderColor: "#243352", borderWidth: 1, borderRadius: 14, padding: 14 },
  sectionTitle: { color: "#94a3b8", fontSize: 12, fontWeight: "700", marginBottom: 8, textTransform: "uppercase" },
  creaseText: { color: "#eef2ff", fontSize: 16, fontWeight: "700" },
  creaseSub: { color: "#cbd5e1", fontSize: 14, marginTop: 2 },
  badgeRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  badge: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: "#18233c",
    borderWidth: 1,
    borderColor: "#243352",
    alignItems: "center",
    justifyContent: "center",
  },
  badgeFour: { backgroundColor: "#1e3a8a", borderColor: "#3b82f6" },
  badgeSix: { backgroundColor: "#581c87", borderColor: "#a855f7" },
  badgeWicket: { backgroundColor: "#7f1d1d", borderColor: "#ef4444" },
  badgeExtra: { backgroundColor: "#78350f", borderColor: "#f59e0b" },
  badgeText: { color: "#fff", fontWeight: "800", fontSize: 12 },
  padGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  padBtn: {
    flex: 1,
    minWidth: 50,
    backgroundColor: "#18233c",
    borderColor: "#243352",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  extraBtn: {
    flex: 1,
    backgroundColor: "#3f2e10",
    borderColor: "#f59e0b",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: "center",
  },
  wicketBtn: {
    flex: 1.5,
    backgroundColor: "#7f1d1d",
    borderColor: "#ef4444",
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 14,
    alignItems: "center",
  },
  padBtnText: { color: "#eef2ff", fontWeight: "800", fontSize: 14 },
  modalBackdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.7)", justifyContent: "flex-end" },
  modalCard: { backgroundColor: "#111a2e", padding: 18, borderTopLeftRadius: 18, borderTopRightRadius: 18 },
  modalRow: { paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: "#243352" },
  closeBtn: { marginTop: 10, paddingVertical: 12, alignItems: "center", backgroundColor: "#18233c", borderRadius: 10 },
});
