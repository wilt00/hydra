import React, { useContext, useEffect } from "react";
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from "react-native";
import { Touchable } from "react-native-gesture-handler";

import {
  getPangramCategory,
  PangramScannablePost,
} from "../../../../api/Pangram";
import { PangramContext } from "../../../../contexts/PangramContext";
import { ThemeContext } from "../../../../contexts/SettingsContexts/ThemeContext";
import { openExternalLink } from "../../../../utils/openExternalLink";

const CATEGORY_COLORS = {
  ai: { background: "#FDE2E2", text: "#9F1C1C" },
  "ai-assisted": { background: "#EDE4FF", text: "#5A2A9D" },
  mixed: { background: "#FFF0C2", text: "#714C00" },
  human: { background: "#DDF5E5", text: "#176B3A" },
} as const;

type PangramBadgeProps = {
  post: PangramScannablePost;
  containerStyle?: StyleProp<ViewStyle>;
};

/**
 * Keep the active badge in a separate component so none of its scan hooks or
 * text processing run while Pangram is disconnected or disabled.
 */
export default function PangramBadge(props: PangramBadgeProps) {
  const { enabled } = useContext(PangramContext);
  if (!enabled) return null;
  const badge = <ActivePangramBadge post={props.post} />;
  return props.containerStyle ? (
    <View style={props.containerStyle}>{badge}</View>
  ) : (
    badge
  );
}

function ActivePangramBadge({ post }: PangramBadgeProps) {
  const { theme } = useContext(ThemeContext);
  const { scanPost, getPostScan } = useContext(PangramContext);
  const scan = getPostScan(post);

  useEffect(() => {
    scanPost(post);
  }, [post.id, post.text, scanPost]);

  if (!scan || scan.status === "loading") {
    return (
      <View style={styles.statusContainer}>
        <ActivityIndicator size={11} color={theme.subtleText} />
        <Text style={[styles.statusText, { color: theme.subtleText }]}>
          Scanning for AI
        </Text>
      </View>
    );
  }

  if (scan.status === "too-short") {
    return (
      <Text style={[styles.statusText, { color: theme.subtleText }]}>
        Too short to check
      </Text>
    );
  }

  if (scan.status === "error") {
    return (
      <Text
        numberOfLines={1}
        style={[styles.statusText, { color: theme.subtleText }]}
      >
        {scan.message}
      </Text>
    );
  }

  const category = getPangramCategory(scan.result);
  const colors = CATEGORY_COLORS[category];
  const label =
    category === "ai-assisted"
      ? "AI-Assisted"
      : (scan.result.prediction_short ?? scan.result.prediction ?? "Unknown");
  const dashboardURL = scan.result.text_query
    ? `https://www.pangram.com/feed/${encodeURIComponent(scan.result.text_query)}`
    : null;

  return (
    <Touchable
      disabled={!dashboardURL}
      onPress={() => dashboardURL && openExternalLink(dashboardURL)}
      activeOpacity={0.6}
      style={[styles.badge, { backgroundColor: colors.background }]}
      accessibilityRole={dashboardURL ? "link" : "text"}
      accessibilityLabel={`Pangram result: ${label}`}
    >
      <Text style={[styles.badgeText, { color: colors.text }]}>{label}</Text>
    </Touchable>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: "flex-start",
    borderRadius: 4,
    marginTop: 5,
    paddingHorizontal: 7,
    paddingVertical: 3,
  },
  badgeText: {
    fontSize: 11,
    fontWeight: "700",
  },
  statusContainer: {
    alignItems: "center",
    flexDirection: "row",
    gap: 5,
    marginTop: 5,
  },
  statusText: {
    fontSize: 11,
    fontStyle: "italic",
    marginTop: 5,
  },
});
