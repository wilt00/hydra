import MaterialCommunityIcons from "@react-native-vector-icons/material-design-icons";
import React, { useContext } from "react";
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";

import PangramLogin from "../../../components/Modals/PangramLogin";
import List from "../../../components/UI/List";
import { ModalContext } from "../../../contexts/ModalContext";
import { PangramContext } from "../../../contexts/PangramContext";
import { ThemeContext } from "../../../contexts/SettingsContexts/ThemeContext";
import { openExternalLink } from "../../../utils/openExternalLink";

export default function Pangram() {
  const { theme } = useContext(ThemeContext);
  const { setModal } = useContext(ModalContext);
  const { ready, connected, enabled, email, disconnect, setEnabled } =
    useContext(PangramContext);

  if (!ready) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator color={theme.text} />
      </View>
    );
  }

  return (
    <>
      <Text style={[styles.description, { color: theme.text }]}>
        Connect your Pangram account to automatically scan the text of Reddit
        posts as they appear in Hydra. Results are shown on each post and can be
        tapped to open the full Pangram report.
      </Text>
      <Text style={[styles.description, { color: theme.subtleText }]}>
        Hydra sends post text, title, author, URL, date, score, and comment
        count directly to Pangram. Like Pangram&apos;s browser extension, only
        body text with at least 50 words is scanned, and scans are limited to
        500 words.
      </Text>
      <List
        title="Pangram AI Detection"
        items={
          connected
            ? [
                {
                  key: "pangramEnabled",
                  icon: (
                    <MaterialCommunityIcons
                      name="robot-outline"
                      size={24}
                      color={theme.text}
                    />
                  ),
                  text: "Scan Reddit posts",
                  rightIcon: (
                    <Switch
                      trackColor={{
                        false: theme.iconSecondary,
                        true: theme.iconPrimary,
                      }}
                      value={enabled}
                      onValueChange={setEnabled}
                    />
                  ),
                  onPress: () => setEnabled(!enabled),
                },
                {
                  key: "pangramAccount",
                  icon: (
                    <MaterialCommunityIcons
                      name="account-check-outline"
                      size={24}
                      color={theme.text}
                    />
                  ),
                  text: email ? `Connected as ${email}` : "Pangram connected",
                  onPress: () => {
                    Alert.alert("Disconnect Pangram?", undefined, [
                      { text: "Cancel", style: "cancel" },
                      {
                        text: "Disconnect",
                        style: "destructive",
                        onPress: disconnect,
                      },
                    ]);
                  },
                },
              ]
            : [
                {
                  key: "connectPangram",
                  icon: (
                    <MaterialCommunityIcons
                      name="login"
                      size={24}
                      color={theme.text}
                    />
                  ),
                  text: "Sign in to Pangram",
                  onPress: () => setModal(<PangramLogin />),
                },
              ]
        }
      />
      <List
        title="More"
        items={[
          {
            key: "pangramWebsite",
            icon: (
              <MaterialCommunityIcons
                name="open-in-new"
                size={24}
                color={theme.text}
              />
            ),
            text: "Open Pangram",
            onPress: () => openExternalLink("https://www.pangram.com"),
          },
        ]}
      />
    </>
  );
}

const styles = StyleSheet.create({
  description: {
    lineHeight: 20,
    marginHorizontal: 15,
    marginTop: 12,
  },
  loadingContainer: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
});
