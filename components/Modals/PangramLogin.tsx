import Feather from "@react-native-vector-icons/feather";
import React, { useContext, useState } from "react";
import { ActivityIndicator, Alert, StyleSheet, Text, View } from "react-native";
import { Touchable } from "react-native-gesture-handler";
import { SafeAreaView } from "react-native-safe-area-context";
import { WebView, WebViewMessageEvent } from "react-native-webview";

import { PangramUser } from "../../api/Pangram";
import { ModalContext } from "../../contexts/ModalContext";
import { PangramContext } from "../../contexts/PangramContext";

const EXTENSION_STORE_HOSTS = [
  "chromewebstore.google.com",
  "chrome.google.com",
  "addons.mozilla.org",
];

const INJECTED_JAVASCRIPT = `
  (() => {
    if (window.__hydraPangramBridge) return true;
    window.__hydraPangramBridge = true;

    const sendPong = () => {
      window.postMessage({ type: 'PANGRAM_PONG' }, 'https://www.pangram.com');
    };

    window.addEventListener('message', event => {
      if (event.origin !== 'https://www.pangram.com') return;
      const message = event.data || {};
      if (message.type === 'PANGRAM_PING') sendPong();
      if (message.type === 'CHROME_EXTENSION_MESSAGE' && message.payload?.user?.sessionId) {
        window.ReactNativeWebView.postMessage(JSON.stringify({
          type: 'PANGRAM_LOGIN',
          user: message.payload.user,
        }));
      }
    });

    sendPong();
    const pongInterval = setInterval(sendPong, 1000);
    setTimeout(() => clearInterval(pongInterval), 60000);
    true;
  })();
`;

export default function PangramLogin() {
  const { setModal } = useContext(ModalContext);
  const { connect } = useContext(PangramContext);
  const [connecting, setConnecting] = useState(false);

  const handleMessage = async (event: WebViewMessageEvent) => {
    if (connecting) return;
    try {
      const message = JSON.parse(event.nativeEvent.data) as {
        type?: string;
        user?: PangramUser;
      };
      if (message.type !== "PANGRAM_LOGIN" || !message.user?.sessionId) return;
      setConnecting(true);
      await connect(message.user);
      setModal(null);
    } catch (error) {
      setConnecting(false);
      Alert.alert(
        "Could not connect Pangram",
        error instanceof Error ? error.message : "Please try again.",
      );
    }
  };

  return (
    <View style={styles.container}>
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.navbar}>
          <View style={styles.titleContainer}>
            <Text style={styles.title}>Connect Pangram</Text>
          </View>
          <Touchable
            onPress={() => setModal(null)}
            style={styles.closeButton}
            hitSlop={15}
          >
            <Feather name="x" size={24} color="white" />
          </Touchable>
        </View>
        <WebView
          source={{ uri: "https://www.pangram.com/chrome/login" }}
          style={styles.webView}
          sharedCookiesEnabled
          thirdPartyCookiesEnabled
          setSupportMultipleWindows={false}
          injectedJavaScriptBeforeContentLoaded={INJECTED_JAVASCRIPT}
          injectedJavaScript={INJECTED_JAVASCRIPT}
          onShouldStartLoadWithRequest={({ url }) => {
            try {
              return !EXTENSION_STORE_HOSTS.includes(new URL(url).hostname);
            } catch {
              return true;
            }
          }}
          onMessage={handleMessage}
        />
        {connecting && (
          <View style={styles.connectingOverlay}>
            <ActivityIndicator color="white" />
            <Text style={styles.connectingText}>Connecting…</Text>
          </View>
        )}
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: "black",
    bottom: 0,
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
    zIndex: 10,
  },
  safeArea: {
    flex: 1,
  },
  navbar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "flex-end",
    minHeight: 44,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  titleContainer: {
    alignItems: "center",
    bottom: 0,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 0,
  },
  title: {
    color: "white",
    fontSize: 18,
    fontWeight: "500",
  },
  closeButton: {
    marginLeft: "auto",
    zIndex: 1,
  },
  webView: {
    flex: 1,
  },
  connectingOverlay: {
    alignItems: "center",
    backgroundColor: "rgba(0, 0, 0, 0.75)",
    bottom: 0,
    gap: 10,
    justifyContent: "center",
    left: 0,
    position: "absolute",
    right: 0,
    top: 44,
  },
  connectingText: {
    color: "white",
  },
});
