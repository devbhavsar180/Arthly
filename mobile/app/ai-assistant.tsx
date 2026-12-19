import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { AIChatLanguage, AIConversation, AIMessage } from "@/types";

const MAX_QUESTIONS = 15;
const LIMIT_BANNER_TEXT =
  "You have reached the 15-message limit for this chat. Start a new chat to continue.";

const SUGGESTED_QUESTIONS = [
  "How much did I spend this month?",
  "Where is my money going?",
  "What is my highest spending category?",
  "Compare my monthly expenses.",
];

const LANG_OPTIONS: { code: AIChatLanguage; label: string }[] = [
  { code: "en", label: "English" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "hi", label: "हिंदी" },
  { code: "auto", label: "Auto" },
];

function formatActivity(iso: string): string {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString("en-IN", {
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return "";
  }
}

export default function MobileAIAssistantScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  // Always open on a fresh New Chat screen (never auto-load previous conversation)
  const [activeConv, setActiveConv] = useState<AIConversation | null>(null);
  const [messages, setMessages] = useState<AIMessage[]>([]);
  const [conversations, setConversations] = useState<AIConversation[]>([]);
  const [historyVisible, setHistoryVisible] = useState(false);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [chatLoading, setChatLoading] = useState(false);

  // Default language is English ("en")
  const [selectedLang, setSelectedLang] = useState<AIChatLanguage>("en");
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);
  const [errorMsg, setErrorMsg] = useState("");

  const listRef = useRef<FlatList<AIMessage>>(null);

  const userQuestionCount = activeConv?.user_message_count ?? 0;
  const limitReached = Boolean(
    activeConv?.limit_reached || userQuestionCount >= MAX_QUESTIONS
  );

  const refreshHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const list = await mobileApi.listAIConversations();
      setConversations(list);
    } catch {
      // non-fatal
    } finally {
      setHistoryLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshHistory();
  }, [refreshHistory]);

  const handleNewChat = useCallback(() => {
    setActiveConv(null);
    setMessages([]);
    setSelectedLang("en");
    setInput("");
    setErrorMsg("");
    setHistoryVisible(false);
  }, []);

  const handleOpenConversation = useCallback(async (id: string) => {
    setChatLoading(true);
    setErrorMsg("");
    try {
      const detail = await mobileApi.getAIConversation(id);
      setActiveConv(detail);
      setMessages(detail.messages || []);
      const lang = detail.language as AIChatLanguage;
      setSelectedLang(lang === "en" || lang === "gu" || lang === "hi" ? lang : "en");
      setHistoryVisible(false);
    } catch (err) {
      setErrorMsg(
        err instanceof ApiError ? err.message : "Could not load conversation."
      );
    } finally {
      setChatLoading(false);
    }
  }, []);

  const handleDeleteConversation = useCallback(
    (id: string) => {
      Alert.alert(
        "Delete Chat",
        "Remove this conversation from your history?",
        [
          { text: "Cancel", style: "cancel" },
          {
            text: "Delete",
            style: "destructive",
            onPress: async () => {
              try {
                await mobileApi.deleteAIConversation(id);
                setConversations((prev) => prev.filter((c) => c.id !== id));
                if (activeConv?.id === id) {
                  handleNewChat();
                }
              } catch {
                Alert.alert("Error", "Failed to delete conversation.");
              }
            },
          },
        ]
      );
    },
    [activeConv?.id, handleNewChat]
  );

  const handleSend = useCallback(
    async (overrideText?: string) => {
      const text = (overrideText ?? input).trim();
      if (!text || sendingRef.current) return;
      if (limitReached) {
        setErrorMsg(LIMIT_BANNER_TEXT);
        return;
      }

      sendingRef.current = true;
      setSending(true);
      setErrorMsg("");
      setInput("");

      try {
        let conv = activeConv;
        if (!conv) {
          conv = await mobileApi.createAIConversation({
            language: selectedLang === "auto" ? "en" : selectedLang,
          });
          setActiveConv(conv);
        }

        const res = await mobileApi.sendAIMessage(conv.id, {
          content: text,
          language: selectedLang === "en" ? "auto" : selectedLang,
        });

        setActiveConv(res.conversation);
        setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
        if (
          res.assistant_message.language === "en" ||
          res.assistant_message.language === "gu" ||
          res.assistant_message.language === "hi"
        ) {
          setSelectedLang(res.assistant_message.language as AIChatLanguage);
        }
        await refreshHistory();
        setTimeout(() => listRef.current?.scrollToEnd({ animated: true }), 120);
      } catch (err) {
        setInput(text);
        if (err instanceof ApiError && err.status === 429) {
          setErrorMsg(LIMIT_BANNER_TEXT);
          if (activeConv) {
            setActiveConv({
              ...activeConv,
              user_message_count: MAX_QUESTIONS,
              remaining_questions: 0,
              limit_reached: true,
            });
          }
        } else if (err instanceof ApiError && err.status === 404) {
          setErrorMsg(
            "Arthly AI endpoint was not found on this server. Make sure the latest backend is deployed (git push to Render) or switch Server URL to your local backend."
          );
        } else {
          setErrorMsg(
            err instanceof ApiError
              ? err.message
              : "Failed to get response from Arthly AI."
          );
        }
      } finally {
        sendingRef.current = false;
        setSending(false);
      }
    },
    [activeConv, input, limitReached, refreshHistory, selectedLang]
  );

  const renderMessage = useCallback(
    ({ item }: { item: AIMessage }) => {
      const isUser = item.role === "user";
      return (
        <View
          style={[
            styles.msgRow,
            isUser ? styles.msgRowUser : styles.msgRowAssistant,
          ]}
        >
          <View
            style={[
              styles.bubble,
              isUser ? styles.bubbleUser : styles.bubbleAssistant,
            ]}
          >
            {!isUser && (
              <View style={styles.aiTag}>
                <Ionicons name="sparkles" size={11} color={colors.brand} />
                <Text style={styles.aiTagText}>Arthly AI</Text>
              </View>
            )}
            <Text
              style={[
                styles.msgText,
                isUser ? styles.msgTextUser : styles.msgTextAssistant,
              ]}
            >
              {item.content}
            </Text>
            <Text
              style={[
                styles.msgMeta,
                isUser ? styles.msgMetaUser : styles.msgMetaAssistant,
              ]}
            >
              {formatActivity(item.created_at)}
              {!isUser ? ` · ${(item.language || "en").toUpperCase()}` : ""}
            </Text>
          </View>
        </View>
      );
    },
    [colors.brand, styles]
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity
          onPress={() => router.back()}
          style={styles.iconBtn}
        >
          <Ionicons name="arrow-back" size={20} color={colors.text} />
        </TouchableOpacity>

        <View style={{ flex: 1 }}>
          <Text style={styles.headerTitle} numberOfLines={1}>
            {activeConv ? activeConv.title : "Arthly AI"}
          </Text>
          <Text style={styles.headerSub}>
            {userQuestionCount}/{MAX_QUESTIONS} questions · Default English
          </Text>
        </View>

        <TouchableOpacity
          onPress={() => {
            refreshHistory();
            setHistoryVisible(true);
          }}
          style={styles.iconBtn}
        >
          <Ionicons name="time-outline" size={20} color={colors.text} />
        </TouchableOpacity>

        <TouchableOpacity onPress={handleNewChat} style={styles.newChatBtn}>
          <Ionicons name="add" size={18} color="#fff" />
        </TouchableOpacity>
      </View>

      {/* Language Selector */}
      <View style={styles.langBar}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false}>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {LANG_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.code}
                onPress={() => setSelectedLang(opt.code)}
                style={[
                  styles.langChip,
                  selectedLang === opt.code && styles.langChipActive,
                ]}
              >
                <Text
                  style={[
                    styles.langChipText,
                    selectedLang === opt.code && styles.langChipTextActive,
                  ]}
                >
                  {opt.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </ScrollView>
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        {chatLoading ? (
          <View style={styles.centerState}>
            <ActivityIndicator color={colors.brand} />
            <Text style={styles.centerText}>Loading conversation...</Text>
          </View>
        ) : messages.length === 0 ? (
          <ScrollView
            contentContainerStyle={styles.welcomeWrap}
            keyboardShouldPersistTaps="handled"
          >
            <View style={styles.welcomeIcon}>
              <Ionicons name="sparkles" size={28} color={colors.brand} />
            </View>
            <Text style={styles.welcomeTitle}>How can I help you today?</Text>
            <Text style={styles.welcomeSub}>
              Ask about monthly expenses, categories, Zepto/Uber/Rapido spend,
              or tap the scan icon to import a payment screenshot.
            </Text>

            <View style={styles.suggestList}>
              {SUGGESTED_QUESTIONS.map((q) => (
                <TouchableOpacity
                  key={q}
                  style={styles.suggestCard}
                  disabled={sending}
                  onPress={() => handleSend(q)}
                >
                  <Text style={styles.suggestText}>{q}</Text>
                  <Ionicons
                    name="arrow-forward"
                    size={16}
                    color={colors.brand}
                  />
                </TouchableOpacity>
              ))}
            </View>
          </ScrollView>
        ) : (
          <FlatList
            ref={listRef}
            data={messages}
            keyExtractor={(m) => m.id}
            renderItem={renderMessage}
            contentContainerStyle={styles.messagesList}
            onContentSizeChange={() =>
              listRef.current?.scrollToEnd({ animated: true })
            }
          />
        )}

        {sending && (
          <View style={styles.typingBar}>
            <ActivityIndicator size="small" color={colors.brand} />
            <Text style={styles.typingText}>
              Analyzing your Arthly records...
            </Text>
          </View>
        )}

        {errorMsg && !limitReached ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{errorMsg}</Text>
          </View>
        ) : null}

        {limitReached && (
          <View style={styles.limitBox}>
            <Text style={styles.limitText}>{LIMIT_BANNER_TEXT}</Text>
            <TouchableOpacity
              onPress={handleNewChat}
              style={styles.limitNewBtn}
            >
              <Ionicons name="add" size={16} color="#fff" />
              <Text style={styles.limitNewText}>New Chat</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Input Bar */}
        <View style={styles.inputBar}>
          <TouchableOpacity
            onPress={() => router.push("/screenshot-import")}
            style={styles.scanBtn}
          >
            <Ionicons name="scan-outline" size={20} color={colors.brand} />
          </TouchableOpacity>
          <TextInput
            style={styles.input}
            value={input}
            onChangeText={setInput}
            editable={!limitReached && !sending}
            placeholder={
              limitReached
                ? "15-message limit reached"
                : "Ask about your finances..."
            }
            placeholderTextColor={colors.textLight}
            multiline
            maxLength={2000}
          />
          <TouchableOpacity
            disabled={limitReached || sending || !input.trim()}
            onPress={() => handleSend()}
            style={[
              styles.sendBtn,
              (limitReached || sending || !input.trim()) && styles.btnDisabled,
            ]}
          >
            <Ionicons name="send" size={17} color="#fff" />
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>

      {/* History Modal (Latest 10 Conversations) */}
      <Modal
        visible={historyVisible}
        animationType="slide"
        transparent
        onRequestClose={() => setHistoryVisible(false)}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.modalSheet}>
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>
                Chat History ({conversations.length}/10)
              </Text>
              <TouchableOpacity
                onPress={() => setHistoryVisible(false)}
                style={styles.iconBtn}
              >
                <Ionicons name="close" size={20} color={colors.text} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              onPress={handleNewChat}
              style={styles.modalNewBtn}
            >
              <Ionicons name="add-circle-outline" size={18} color="#fff" />
              <Text style={styles.modalNewText}>Start New Chat</Text>
            </TouchableOpacity>

            {historyLoading && conversations.length === 0 ? (
              <ActivityIndicator
                style={{ marginVertical: 24 }}
                color={colors.brand}
              />
            ) : conversations.length === 0 ? (
              <Text style={styles.emptyHist}>
                No saved conversations yet. The latest 10 chats are stored here.
              </Text>
            ) : (
              <FlatList
                data={conversations}
                keyExtractor={(c) => c.id}
                contentContainerStyle={{ gap: 8, paddingBottom: 20 }}
                renderItem={({ item }) => {
                  const isActive = activeConv?.id === item.id;
                  return (
                    <TouchableOpacity
                      style={[
                        styles.histCard,
                        isActive && styles.histCardActive,
                      ]}
                      onPress={() => handleOpenConversation(item.id)}
                    >
                      <View style={{ flex: 1 }}>
                        <View
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 6,
                          }}
                        >
                          <Text style={styles.histTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                          {isActive && (
                            <Text style={styles.currentBadge}>CURRENT</Text>
                          )}
                        </View>
                        <Text style={styles.histMeta}>
                          {formatActivity(item.last_activity_at)} ·{" "}
                          {item.user_message_count}/
                          {item.max_user_messages || MAX_QUESTIONS}
                        </Text>
                      </View>
                      <TouchableOpacity
                        onPress={() => handleDeleteConversation(item.id)}
                        style={{ padding: 6 }}
                      >
                        <Ionicons
                          name="trash-outline"
                          size={18}
                          color={colors.rose}
                        />
                      </TouchableOpacity>
                    </TouchableOpacity>
                  );
                }}
              />
            )}
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: colors.ivory },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    iconBtn: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    newChatBtn: {
      width: 36,
      height: 36,
      borderRadius: 10,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitle: { fontSize: 15, fontWeight: "800", color: colors.text },
    headerSub: { fontSize: 11, color: colors.textMuted },
    langBar: {
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    langChip: {
      paddingHorizontal: 12,
      paddingVertical: 5,
      borderRadius: 99,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
    },
    langChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    langChipText: { fontSize: 12, fontWeight: "600", color: colors.textMuted },
    langChipTextActive: { color: "#fff", fontWeight: "700" },
    centerState: {
      flex: 1,
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
    },
    centerText: { fontSize: 12, color: colors.textMuted },
    welcomeWrap: {
      flexGrow: 1,
      justifyContent: "center",
      alignItems: "center",
      padding: 20,
    },
    welcomeIcon: {
      width: 58,
      height: 58,
      borderRadius: 18,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 14,
    },
    welcomeTitle: {
      fontSize: 22,
      fontWeight: "800",
      color: colors.text,
      textAlign: "center",
    },
    welcomeSub: {
      fontSize: 12.5,
      color: colors.textMuted,
      textAlign: "center",
      marginTop: 6,
      marginBottom: 20,
      lineHeight: 18,
    },
    suggestList: { width: "100%", gap: 8 },
    suggestCard: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: 14,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    suggestText: {
      flex: 1,
      fontSize: 13,
      fontWeight: "600",
      color: colors.text,
      paddingRight: 8,
    },
    messagesList: { padding: 14, gap: 10 },
    msgRow: { flexDirection: "row" },
    msgRowUser: { justifyContent: "flex-end" },
    msgRowAssistant: { justifyContent: "flex-start" },
    bubble: { maxWidth: "85%", borderRadius: 16, padding: 12 },
    bubbleUser: {
      backgroundColor: colors.brand,
      borderBottomRightRadius: 4,
    },
    bubbleAssistant: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderBottomLeftRadius: 4,
    },
    aiTag: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      marginBottom: 4,
    },
    aiTagText: { fontSize: 10, fontWeight: "800", color: colors.brand },
    msgText: { fontSize: 13.5, lineHeight: 20 },
    msgTextUser: { color: "#fff" },
    msgTextAssistant: { color: colors.text },
    msgMeta: { fontSize: 10, marginTop: 6 },
    msgMetaUser: { color: "rgba(255,255,255,0.75)", textAlign: "right" },
    msgMetaAssistant: { color: colors.textLight },
    typingBar: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 14,
      paddingVertical: 6,
    },
    typingText: { fontSize: 12, color: colors.textMuted },
    errorBox: {
      marginHorizontal: 12,
      marginBottom: 6,
      padding: 10,
      borderRadius: 10,
      backgroundColor: colors.brandSoft,
    },
    errorText: { fontSize: 12, color: colors.rose, fontWeight: "600" },
    limitBox: {
      marginHorizontal: 12,
      marginBottom: 6,
      padding: 12,
      borderRadius: 12,
      backgroundColor: colors.amberSoft,
      gap: 8,
    },
    limitText: { fontSize: 12, fontWeight: "700", color: colors.amber },
    limitNewBtn: {
      flexDirection: "row",
      alignItems: "center",
      alignSelf: "flex-start",
      gap: 4,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 10,
      backgroundColor: colors.brand,
    },
    limitNewText: { fontSize: 12, fontWeight: "700", color: "#fff" },
    inputBar: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    scanBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    input: {
      flex: 1,
      maxHeight: 96,
      minHeight: 40,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 9,
      fontSize: 14,
      color: colors.text,
    },
    sendBtn: {
      width: 40,
      height: 40,
      borderRadius: 12,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    btnDisabled: { opacity: 0.45 },
    modalBackdrop: {
      flex: 1,
      backgroundColor: "rgba(15,23,42,0.5)",
      justifyContent: "flex-end",
    },
    modalSheet: {
      maxHeight: "78%",
      backgroundColor: colors.surface,
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      padding: 16,
      gap: 12,
    },
    modalHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    modalTitle: { fontSize: 16, fontWeight: "800", color: colors.text },
    modalNewBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: colors.brand,
      paddingVertical: 11,
      borderRadius: 12,
    },
    modalNewText: { color: "#fff", fontSize: 13, fontWeight: "700" },
    emptyHist: {
      textAlign: "center",
      color: colors.textMuted,
      fontSize: 12,
      paddingVertical: 20,
    },
    histCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      padding: 12,
      borderRadius: 12,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
    },
    histCardActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    histTitle: {
      flex: 1,
      fontSize: 13,
      fontWeight: "700",
      color: colors.text,
    },
    currentBadge: {
      fontSize: 9,
      fontWeight: "800",
      color: "#fff",
      backgroundColor: colors.brand,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 4,
    },
    histMeta: { fontSize: 11, color: colors.textMuted, marginTop: 2 },
  });
