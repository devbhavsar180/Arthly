import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
<<<<<<< HEAD
  FlatList,
  KeyboardAvoidingView,
  Modal,
=======
  KeyboardAvoidingView,
  NativeModules,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
<<<<<<< HEAD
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
=======
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { ApiError, mobileApi } from "@/lib/api";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency } from "@/lib/format";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { AiChartCard } from "@/components/ai/AiChartCard";
import { AiConfirmationCard } from "@/components/ai/AiConfirmationCard";
import {
  AiChatResponse,
  AiClientAction,
  AiInsightsResponse,
  AiMemoryItem,
  AiSummaryCard,
  AiTablePayload,
  AiTransactionDraft,
  AiChartPayload,
  Category,
} from "@/types";

const { ArthlySpeechModule } = NativeModules;

interface ChatUiMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  language: string;
  spoken_reply?: string;
  cards?: AiSummaryCard[];
  charts?: AiChartPayload[];
  table?: AiTablePayload | null;
  action_draft?: AiTransactionDraft | null;
  client_action?: AiClientAction | null;
  suggestions?: string[];
  warnings?: string[];
  feedback?: "UP" | "DOWN" | null;
  failedText?: string;
}

const LANG_OPTIONS = [
  { code: "auto", label: "Auto" },
  { code: "gu", label: "ગુજરાતી" },
  { code: "hi", label: "हिंदी" },
  { code: "en", label: "English" },
] as const;

const STARTER_CHIPS = [
  "How much did I spend this month?",
  "Where am I spending the most money?",
  "Compare last month and this month",
  "How much money did I save this month?",
  "Predict my expenses this month",
  "Can I reduce my monthly expenses?",
  "Aaje 200 rupiya food ma kharchya",
  "Help me save 1 lakh in 12 months",
];

export default function AiAssistantScreen() {
  const router = useRouter();
  const { autoVoice } = useLocalSearchParams<{ autoVoice?: string }>();
  const { currencySymbol, currencyCode } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => createStyles(colors), [colors]);

  const scrollRef = useRef<ScrollView>(null);

  const [activeTab, setActiveTab] = useState<"chat" | "insights" | "memory">("chat");
  const [compactSheet, setCompactSheet] = useState(false);
  const [selectedLang, setSelectedLang] = useState<"auto" | "en" | "gu" | "hi">("auto");
  const [autoSpeak, setAutoSpeak] = useState(false);

  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatUiMessage[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [inputText, setInputText] = useState("");
  const [loadingInit, setLoadingInit] = useState(true);
  const [sending, setSending] = useState(false);
  const [listening, setListening] = useState(false);

  const [insightsData, setInsightsData] = useState<AiInsightsResponse | null>(null);
  const [loadingInsights, setLoadingInsights] = useState(false);

  const [memories, setMemories] = useState<AiMemoryItem[]>([]);
  const [loadingMemory, setLoadingMemory] = useState(false);
  const [newMemKey, setNewMemKey] = useState("");
  const [newMemVal, setNewMemVal] = useState("");
  const [editingMemId, setEditingMemId] = useState<string | null>(null);
  const [editingMemVal, setEditingMemVal] = useState("");

  const fmt = (v: number) => formatCurrency(v, currencySymbol, currencyCode);

  const speakReply = useCallback((text: string, lang: string) => {
    try {
      if (Platform.OS === "android" && ArthlySpeechModule?.speakText && text) {
        ArthlySpeechModule.speakText(text, lang);
      }
    } catch {}
  }, []);

  const stopSpeaking = useCallback(() => {
    try {
      ArthlySpeechModule?.stopSpeaking?.();
    } catch {}
  }, []);

  useEffect(() => {
    return () => stopSpeaking();
  }, [stopSpeaking]);

  const loadChatAndCategories = useCallback(async () => {
    setLoadingInit(true);
    try {
      const [hist, cats] = await Promise.all([
        mobileApi.aiHistory({ limit: 40 }),
        mobileApi.listCategories().catch(() => [] as Category[]),
      ]);
      setCategories(cats);
      if (hist.conversation_id) {
        setConversationId(hist.conversation_id);
      }
      if (hist.messages && hist.messages.length > 0) {
        setMessages(
          hist.messages.map((m) => ({
            id: m.id,
            role: m.role,
            content: m.content,
            language: m.language,
            spoken_reply: m.structured_payload?.spoken_reply,
            cards: m.structured_payload?.cards || [],
            charts: m.structured_payload?.charts || [],
            table: m.structured_payload?.table || null,
            action_draft: m.structured_payload?.action_draft || null,
            client_action: m.structured_payload?.client_action || null,
            suggestions: m.structured_payload?.suggestions || [],
            warnings: m.structured_payload?.warnings || [],
            feedback: m.feedback || null,
          }))
        );
      }
    } catch {
      // Initial empty state is fine
    } finally {
      setLoadingInit(false);
    }
  }, []);

  const loadInsights = useCallback(async () => {
    setLoadingInsights(true);
    try {
      const res = await mobileApi.aiInsights();
      setInsightsData(res);
    } catch (err) {
      Alert.alert("Insights Error", err instanceof ApiError ? err.message : "Unable to load AI insights.");
    } finally {
      setLoadingInsights(false);
    }
  }, []);

  const loadMemories = useCallback(async () => {
    setLoadingMemory(true);
    try {
      const rows = await mobileApi.aiListMemory();
      setMemories(rows);
    } catch {
      // ignore
    } finally {
      setLoadingMemory(false);
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
    }
  }, []);

  useEffect(() => {
<<<<<<< HEAD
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
=======
    loadChatAndCategories();
  }, [loadChatAndCategories]);

  const executeClientAction = useCallback(
    async (action: AiClientAction) => {
      try {
        if (action.action_type === "DOWNLOAD_REPORT" && action.download_endpoint) {
          await mobileApi.downloadReportPath(
            action.download_endpoint,
            action.filename || `arthly_report_${Date.now()}.pdf`
          );
          Alert.alert("Report Ready", `${action.label} completed.`);
        } else if (action.action_type === "NAVIGATE" && action.mobile_route) {
          setTimeout(() => {
            router.push({
              pathname: action.mobile_route as any,
              params: action.params || {},
            });
          }, 450);
        }
      } catch (err) {
        Alert.alert(
          "Action Error",
          err instanceof ApiError ? err.message : "Could not complete action."
        );
      }
    },
    [router]
  );

  const autoVoiceTriggeredRef = useRef(false);

  useEffect(() => {
    if (activeTab === "insights") loadInsights();
    if (activeTab === "memory") loadMemories();
  }, [activeTab, loadInsights, loadMemories]);

  const sendMessage = async (textOverride?: string, source: "text" | "voice" = "text") => {
    const clean = (textOverride ?? inputText).trim();
    if (!clean || sending) return;

    if (!textOverride) setInputText("");
    const tempUserId = `u-${Date.now()}`;
    setMessages((prev) => [
      ...prev,
      { id: tempUserId, role: "user", content: clean, language: selectedLang },
    ]);
    setSending(true);
    setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 80);

    try {
      const res: AiChatResponse =
        source === "voice"
          ? await mobileApi.aiVoiceParse({
              message: clean,
              conversation_id: conversationId,
              language: selectedLang,
              auto_execute: true,
            })
          : await mobileApi.aiChat({
              message: clean,
              conversation_id: conversationId,
              language: selectedLang,
              source: "text",
              auto_execute: false,
            });

      setConversationId(res.conversation_id);
      setMessages((prev) => [
        ...prev,
        {
          id: res.message_id,
          role: "assistant",
          content: res.reply,
          language: res.language,
          spoken_reply: res.spoken_reply,
          cards: res.cards,
          charts: res.charts,
          table: res.table,
          action_draft: res.action_draft,
          client_action: res.client_action,
          suggestions: res.suggestions,
          warnings: res.warnings,
          feedback: null,
        },
      ]);

      if (autoSpeak && res.spoken_reply) {
        speakReply(res.spoken_reply, res.language);
      }

      if (res.client_action) {
        await executeClientAction(res.client_action);
      }
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : "Connection failed. Please retry.";
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: "assistant",
          content: msg,
          language: "en",
          failedText: clean,
        },
      ]);
    } finally {
      setSending(false);
      setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 120);
    }
  };

  const handleVoiceMic = async () => {
    if (listening || sending) return;
    if (Platform.OS !== "android" || !ArthlySpeechModule?.startVoiceRecognition) {
      Alert.alert(
        "Voice Input Fallback",
        "Native speech recognizer is unavailable here. Tap the input field and use your keyboard microphone or type in Gujarati/Hindi/English."
      );
      return;
    }

    setListening(true);
    try {
      const langParam = selectedLang === "auto" ? "gu" : selectedLang;
      const result = await ArthlySpeechModule.startVoiceRecognition(
        langParam,
        "Speak expense or question (Gujarati / Hindi / English)"
      );
      if (result?.text) {
        await sendMessage(String(result.text), "voice");
      }
    } catch (err: any) {
      const code = err?.code || "";
      if (code !== "CANCELLED") {
        Alert.alert(
          "Voice Fallback",
          err?.message || "Speech recognition unavailable on this device. Please type or use your keyboard microphone."
        );
      }
    } finally {
      setListening(false);
    }
  };

  useEffect(() => {
    if (autoVoice === "1" && !loadingInit && !autoVoiceTriggeredRef.current) {
      autoVoiceTriggeredRef.current = true;
      setTimeout(() => {
        handleVoiceMic();
      }, 300);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoVoice, loadingInit]);

  const handleClearHistory = () => {
    Alert.alert("Clear Chat History", "Start a fresh AI conversation?", [
      { text: "Cancel", style: "cancel" },
      {
        text: "Clear",
        style: "destructive",
        onPress: async () => {
          try {
            await mobileApi.aiClearHistory();
            setMessages([]);
            setConversationId(null);
          } catch {}
        },
      },
    ]);
  };

  const handleFeedback = async (msgId: string, val: "UP" | "DOWN") => {
    setMessages((prev) =>
      prev.map((m) => (m.id === msgId ? { ...m, feedback: val } : m))
    );
    try {
      await mobileApi.aiFeedback(msgId, val);
    } catch {}
  };

  const handleAddMemory = async () => {
    if (!newMemKey.trim() || !newMemVal.trim()) return;
    try {
      await mobileApi.aiUpsertMemory({
        memory_key: newMemKey.trim(),
        memory_value: newMemVal.trim(),
        category: "PREFERENCE",
      });
      setNewMemKey("");
      setNewMemVal("");
      loadMemories();
    } catch (err) {
      Alert.alert("Error", err instanceof ApiError ? err.message : "Could not save memory.");
    }
  };

  const handleSaveMemoryEdit = async (id: string) => {
    if (!editingMemVal.trim()) return;
    try {
      await mobileApi.aiEditMemory(id, { memory_value: editingMemVal.trim() });
      setEditingMemId(null);
      setEditingMemVal("");
      loadMemories();
    } catch {}
  };

  const handleDeleteMemory = async (id: string) => {
    try {
      await mobileApi.aiDeleteMemory(id);
      setMemories((prev) => prev.filter((m) => m.id !== id));
    } catch {}
  };

  return (
    <View style={[styles.backdrop, compactSheet && styles.backdropSheet]}>
      <SafeAreaView style={[styles.safe, compactSheet && styles.sheetContainer]}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <View style={styles.logoDot}>
              <Ionicons name="sparkles" size={18} color="#fff" />
            </View>
            <View>
              <Text style={styles.title}>Arthly AI</Text>
              <Text style={styles.subtitle}>Personal Finance Intelligence</Text>
            </View>
          </View>

          <View style={styles.headerActions}>
            <TouchableOpacity
              onPress={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((s) => !s);
              }}
              style={[styles.iconBtn, autoSpeak && styles.iconBtnActive]}
              accessibilityLabel="Toggle voice replies"
            >
              <Ionicons
                name={autoSpeak ? "volume-high" : "volume-mute-outline"}
                size={18}
                color={autoSpeak ? "#fff" : colors.textMuted}
              />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => setCompactSheet((c) => !c)}
              style={styles.iconBtn}
              accessibilityLabel="Toggle sheet size"
            >
              <Ionicons
                name={compactSheet ? "expand-outline" : "contract-outline"}
                size={18}
                color={colors.textMuted}
              />
            </TouchableOpacity>
            <TouchableOpacity onPress={handleClearHistory} style={styles.iconBtn}>
              <Ionicons name="trash-outline" size={18} color={colors.textMuted} />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
              <Ionicons name="close" size={20} color={colors.text} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Sub-Navigation Tabs + Language Bar */}
        <View style={styles.navBar}>
          <View style={styles.tabGroup}>
            {(["chat", "insights", "memory"] as const).map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => setActiveTab(t)}
                style={[styles.tabPill, activeTab === t && styles.tabPillActive]}
              >
                <Text style={[styles.tabText, activeTab === t && styles.tabTextActive]}>
                  {t === "chat" ? "Chat" : t === "insights" ? "Insights" : "Memory"}
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
                </Text>
              </TouchableOpacity>
            ))}
          </View>
<<<<<<< HEAD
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
=======

          {activeTab === "chat" && (
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
              {LANG_OPTIONS.map((l) => (
                <TouchableOpacity
                  key={l.code}
                  onPress={() => setSelectedLang(l.code)}
                  style={[styles.langPill, selectedLang === l.code && styles.langPillActive]}
                >
                  <Text style={[styles.langText, selectedLang === l.code && styles.langTextActive]}>
                    {l.label}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        {/* CHAT TAB */}
        {activeTab === "chat" && (
          <KeyboardAvoidingView
            behavior={Platform.OS === "ios" ? "padding" : undefined}
            style={{ flex: 1 }}
            keyboardVerticalOffset={10}
          >
            <ScrollView
              ref={scrollRef}
              contentContainerStyle={styles.chatScroll}
              keyboardShouldPersistTaps="handled"
            >
              {loadingInit ? (
                <ActivityIndicator color={colors.brand} style={{ marginTop: 30 }} />
              ) : messages.length === 0 ? (
                <View style={styles.welcomeBox}>
                  <View style={styles.welcomeIcon}>
                    <Ionicons name="sparkles" size={26} color={colors.brand} />
                  </View>
                  <Text style={styles.welcomeTitle}>Ask Arthly About Your Finances</Text>
                  <Text style={styles.welcomeSub}>
                    Analyze spending, compare months, predict monthly totals, or speak/type expenses in Gujarati, Hindi, or English.
                  </Text>
                  <View style={styles.chipsWrap}>
                    {STARTER_CHIPS.map((q) => (
                      <TouchableOpacity
                        key={q}
                        onPress={() => sendMessage(q)}
                        style={styles.suggestionChip}
                      >
                        <Text style={styles.suggestionText}>{q}</Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              ) : (
                messages.map((m) => {
                  const isUser = m.role === "user";
                  return (
                    <View
                      key={m.id}
                      style={[styles.msgContainer, isUser ? styles.msgUserWrap : styles.msgAiWrap]}
                    >
                      <View style={[styles.bubble, isUser ? styles.userBubble : styles.aiBubble]}>
                        <Text style={[styles.msgText, isUser && { color: "#fff" }]}>
                          {m.content}
                        </Text>

                        {m.warnings && m.warnings.length > 0 && (
                          <View style={styles.warnBox}>
                            {m.warnings.map((w, wi) => (
                              <Text key={wi} style={styles.warnLine}>• {w}</Text>
                            ))}
                          </View>
                        )}

                        {/* Summary Cards */}
                        {m.cards && m.cards.length > 0 && (
                          <View style={styles.cardsGrid}>
                            {m.cards.map((c, ci) => (
                              <View key={ci} style={styles.miniCard}>
                                <Text style={styles.miniLabel}>{c.label}</Text>
                                <Text
                                  style={[
                                    styles.miniVal,
                                    c.tone === "positive" && { color: colors.sage },
                                    c.tone === "negative" && { color: colors.rose },
                                    c.tone === "warning" && { color: colors.amber },
                                    c.tone === "brand" && { color: colors.brand },
                                  ]}
                                >
                                  {c.value}
                                </Text>
                                {c.subtext ? <Text style={styles.miniSub}>{c.subtext}</Text> : null}
                              </View>
                            ))}
                          </View>
                        )}

                        {/* Interactive Charts */}
                        {m.charts &&
                          m.charts.map((ch, chi) => (
                            <AiChartCard key={chi} chart={ch} currencySymbol={currencySymbol} />
                          ))}

                        {/* Structured Table */}
                        {m.table && m.table.rows.length > 0 && (
                          <View style={styles.tableBox}>
                            <Text style={styles.tableTitle}>{m.table.title}</Text>
                            <View style={styles.tableHeaderRow}>
                              {m.table.headers.map((h, hi) => (
                                <Text key={hi} style={styles.tableHeaderCell} numberOfLines={1}>
                                  {h}
                                </Text>
                              ))}
                            </View>
                            {m.table.rows.slice(0, 8).map((row, ri) => (
                              <View key={ri} style={styles.tableRow}>
                                {row.map((cell, ci) => (
                                  <Text key={ci} style={styles.tableCell} numberOfLines={1}>
                                    {cell}
                                  </Text>
                                ))}
                              </View>
                            ))}
                          </View>
                        )}

                        {/* Confirmation Card */}
                        {m.action_draft && (
                          <AiConfirmationCard
                            draft={m.action_draft}
                            categories={categories}
                            currencySymbol={currencySymbol}
                            onConfirmed={(okMsg) => {
                              setMessages((prev) => [
                                ...prev,
                                {
                                  id: `saved-${Date.now()}`,
                                  role: "assistant",
                                  content: okMsg,
                                  language: m.language,
                                  spoken_reply: okMsg,
                                },
                              ]);
                              if (autoSpeak) speakReply(okMsg, m.language);
                            }}
                          />
                        )}

                        {m.client_action && (
                          <TouchableOpacity
                            onPress={() => executeClientAction(m.client_action!)}
                            style={{
                              flexDirection: "row",
                              alignItems: "center",
                              gap: 6,
                              alignSelf: "flex-start",
                              backgroundColor: colors.brand,
                              paddingHorizontal: 12,
                              paddingVertical: 8,
                              borderRadius: 10,
                            }}
                          >
                            <Ionicons
                              name={
                                m.client_action.action_type === "DOWNLOAD_REPORT"
                                  ? "download-outline"
                                  : "open-outline"
                              }
                              size={15}
                              color="#fff"
                            />
                            <Text style={{ color: "#fff", fontSize: 12, fontWeight: "700" }}>
                              {m.client_action.label}
                            </Text>
                          </TouchableOpacity>
                        )}

                        {/* Retry on error */}
                        {m.failedText && (
                          <TouchableOpacity
                            onPress={() => sendMessage(m.failedText)}
                            style={styles.retryBtn}
                          >
                            <Ionicons name="refresh" size={14} color={colors.brand} />
                            <Text style={styles.retryText}>Retry</Text>
                          </TouchableOpacity>
                        )}

                        {/* Assistant Tools Row: Speak + Feedback */}
                        {!isUser && !m.failedText && (
                          <View style={styles.msgFooter}>
                            <TouchableOpacity
                              onPress={() => speakReply(m.spoken_reply || m.content, m.language)}
                              style={styles.footerIconBtn}
                            >
                              <Ionicons name="volume-medium-outline" size={15} color={colors.textMuted} />
                              <Text style={styles.footerIconLabel}>Listen</Text>
                            </TouchableOpacity>
                            <View style={{ flexDirection: "row", gap: 10 }}>
                              <TouchableOpacity onPress={() => handleFeedback(m.id, "UP")}>
                                <Ionicons
                                  name={m.feedback === "UP" ? "thumbs-up" : "thumbs-up-outline"}
                                  size={15}
                                  color={m.feedback === "UP" ? colors.sage : colors.textLight}
                                />
                              </TouchableOpacity>
                              <TouchableOpacity onPress={() => handleFeedback(m.id, "DOWN")}>
                                <Ionicons
                                  name={m.feedback === "DOWN" ? "thumbs-down" : "thumbs-down-outline"}
                                  size={15}
                                  color={m.feedback === "DOWN" ? colors.rose : colors.textLight}
                                />
                              </TouchableOpacity>
                            </View>
                          </View>
                        )}
                      </View>

                      {/* Contextual Follow-up Chips */}
                      {!isUser && m.suggestions && m.suggestions.length > 0 && (
                        <ScrollView
                          horizontal
                          showsHorizontalScrollIndicator={false}
                          contentContainerStyle={{ gap: 6, marginTop: 6 }}
                        >
                          {m.suggestions.map((sug, si) => (
                            <TouchableOpacity
                              key={si}
                              onPress={() => sendMessage(sug)}
                              style={styles.followupChip}
                            >
                              <Text style={styles.followupText}>{sug}</Text>
                            </TouchableOpacity>
                          ))}
                        </ScrollView>
                      )}
                    </View>
                  );
                })
              )}

              {sending && (
                <View style={styles.typingBox}>
                  <ActivityIndicator size="small" color={colors.brand} />
                  <Text style={styles.typingText}>Arthly AI is analyzing your data...</Text>
                </View>
              )}
            </ScrollView>

            {/* Input Composer */}
            <View style={styles.composerWrap}>
              <TouchableOpacity
                onPress={handleVoiceMic}
                style={[styles.micBtn, listening && { backgroundColor: colors.rose }]}
                accessibilityLabel="Voice input"
              >
                <Ionicons
                  name={listening ? "radio-button-on" : "mic-outline"}
                  size={20}
                  color={listening ? "#fff" : colors.brand}
                />
              </TouchableOpacity>

              <TextInput
                style={styles.textInput}
                value={inputText}
                onChangeText={setInputText}
                placeholder="Ask Arthly or type an expense..."
                placeholderTextColor={colors.textLight}
                multiline
                maxLength={800}
              />

              <TouchableOpacity
                onPress={() => sendMessage()}
                disabled={!inputText.trim() || sending}
                style={[styles.sendBtn, (!inputText.trim() || sending) && { opacity: 0.45 }]}
              >
                <Ionicons name="send" size={17} color="#fff" />
              </TouchableOpacity>
            </View>
          </KeyboardAvoidingView>
        )}

        {/* INSIGHTS TAB */}
        {activeTab === "insights" && (
          <ScrollView contentContainerStyle={styles.tabScroll}>
            {loadingInsights ? (
              <ActivityIndicator color={colors.brand} style={{ marginTop: 30 }} />
            ) : insightsData ? (
              <>
                <View style={styles.cardsGrid}>
                  <View style={styles.miniCard}>
                    <Text style={styles.miniLabel}>Spent This Month</Text>
                    <Text style={[styles.miniVal, { color: colors.rose }]}>
                      {fmt(insightsData.current_month_spend)}
                    </Text>
                  </View>
                  <View style={styles.miniCard}>
                    <Text style={styles.miniLabel}>Est. End-of-Month</Text>
                    <Text style={[styles.miniVal, { color: colors.amber }]}>
                      {insightsData.predicted_month_spend != null
                        ? fmt(insightsData.predicted_month_spend)
                        : "Need data"}
                    </Text>
                    <Text style={styles.miniSub}>Estimated projection</Text>
                  </View>
                  <View style={styles.miniCard}>
                    <Text style={styles.miniLabel}>Month Savings</Text>
                    <Text
                      style={[
                        styles.miniVal,
                        { color: insightsData.current_month_savings >= 0 ? colors.sage : colors.rose },
                      ]}
                    >
                      {fmt(insightsData.current_month_savings)}
                    </Text>
                  </View>
                  <View style={styles.miniCard}>
                    <Text style={styles.miniLabel}>Learned Rules</Text>
                    <Text style={[styles.miniVal, { color: colors.brand }]}>
                      {insightsData.learned_categories_count}
                    </Text>
                    <Text style={styles.miniSub}>Personal ML feedback</Text>
                  </View>
                </View>

                {insightsData.insights.map((item) => (
                  <View key={item.id} style={styles.insightCard}>
                    <View style={styles.insightTop}>
                      <Text style={styles.insightCat}>{item.category}</Text>
                      {item.is_estimate && (
                        <View style={styles.estimateBadge}>
                          <Text style={styles.estimateText}>ESTIMATE</Text>
                        </View>
                      )}
                      {item.metric ? <Text style={styles.insightMetric}>{item.metric}</Text> : null}
                    </View>
                    <Text style={styles.insightTitle}>{item.title}</Text>
                    <Text style={styles.insightDesc}>{item.description}</Text>
                  </View>
                ))}
              </>
            ) : (
              <Text style={styles.emptyHint}>Unable to load insights right now.</Text>
            )}
          </ScrollView>
        )}

        {/* MEMORY TAB */}
        {activeTab === "memory" && (
          <ScrollView contentContainerStyle={styles.tabScroll}>
            <View style={styles.memAddBox}>
              <Text style={styles.sectionTitle}>Add AI Preference / Memory</Text>
              <TextInput
                style={styles.memInput}
                value={newMemKey}
                onChangeText={setNewMemKey}
                placeholder="Key (e.g. preferred_language, monthly_target)"
                placeholderTextColor={colors.textLight}
              />
              <TextInput
                style={styles.memInput}
                value={newMemVal}
                onChangeText={setNewMemVal}
                placeholder="Value (e.g. gu, save 15000 per month)"
                placeholderTextColor={colors.textLight}
              />
              <TouchableOpacity style={styles.saveMemBtn} onPress={handleAddMemory}>
                <Text style={styles.saveMemText}>Save Memory</Text>
              </TouchableOpacity>
            </View>

            {loadingMemory ? (
              <ActivityIndicator color={colors.brand} />
            ) : memories.length === 0 ? (
              <Text style={styles.emptyHint}>
                No saved AI memories yet. When you adjust categories or set preferences, they appear here.
              </Text>
            ) : (
              memories.map((mem) => (
                <View key={mem.id} style={styles.insightCard}>
                  <View style={styles.insightTop}>
                    <Text style={styles.insightCat}>{mem.category} · {mem.source}</Text>
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <TouchableOpacity
                        onPress={() => {
                          setEditingMemId(mem.id);
                          setEditingMemVal(mem.memory_value);
                        }}
                      >
                        <Ionicons name="create-outline" size={16} color={colors.brand} />
                      </TouchableOpacity>
                      <TouchableOpacity onPress={() => handleDeleteMemory(mem.id)}>
                        <Ionicons name="trash-outline" size={16} color={colors.rose} />
                      </TouchableOpacity>
                    </View>
                  </View>
                  <Text style={styles.insightTitle}>{mem.memory_key}</Text>
                  {editingMemId === mem.id ? (
                    <View style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
                      <TextInput
                        style={[styles.memInput, { flex: 1 }]}
                        value={editingMemVal}
                        onChangeText={setEditingMemVal}
                      />
                      <TouchableOpacity
                        style={[styles.saveMemBtn, { paddingHorizontal: 14 }]}
                        onPress={() => handleSaveMemoryEdit(mem.id)}
                      >
                        <Text style={styles.saveMemText}>Save</Text>
                      </TouchableOpacity>
                    </View>
                  ) : (
                    <Text style={styles.insightDesc}>{mem.memory_value}</Text>
                  )}
                </View>
              ))
            )}
          </ScrollView>
        )}
      </SafeAreaView>
    </View>
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
  );
}

const createStyles = (colors: AppThemeColors) =>
  StyleSheet.create({
<<<<<<< HEAD
    safe: { flex: 1, backgroundColor: colors.ivory },
    header: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 10,
=======
    backdrop: { flex: 1, backgroundColor: colors.ivory },
    backdropSheet: { backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "flex-end" },
    safe: { flex: 1, backgroundColor: colors.ivory },
    sheetContainer: {
      flex: 0,
      height: "84%",
      borderTopLeftRadius: 24,
      borderTopRightRadius: 24,
      overflow: "hidden",
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      paddingHorizontal: 16,
      paddingVertical: 12,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
<<<<<<< HEAD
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
=======
    headerLeft: { flexDirection: "row", alignItems: "center", gap: 10 },
    logoDot: {
      width: 36,
      height: 36,
      borderRadius: 12,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
<<<<<<< HEAD
    headerTitle: { fontSize: 15, fontWeight: "800", color: colors.text },
    headerSub: { fontSize: 11, color: colors.textMuted },
    langBar: {
      paddingHorizontal: 12,
=======
    title: { fontSize: 16, fontWeight: "800", color: colors.text },
    subtitle: { fontSize: 11, color: colors.textMuted },
    headerActions: { flexDirection: "row", alignItems: "center", gap: 6 },
    iconBtn: {
      width: 34,
      height: 34,
      borderRadius: 10,
      backgroundColor: colors.ivory,
      alignItems: "center",
      justifyContent: "center",
    },
    iconBtnActive: { backgroundColor: colors.brand },
    navBar: {
      paddingHorizontal: 16,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      paddingVertical: 8,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
<<<<<<< HEAD
    },
    langChip: {
      paddingHorizontal: 12,
      paddingVertical: 5,
=======
      gap: 8,
    },
    tabGroup: { flexDirection: "row", gap: 8 },
    tabPill: {
      paddingHorizontal: 14,
      paddingVertical: 6,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      borderRadius: 99,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
    },
<<<<<<< HEAD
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
=======
    tabPillActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    tabText: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
    tabTextActive: { color: "#fff" },
    langPill: {
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 99,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
    },
    langPillActive: { backgroundColor: colors.brandSoft, borderColor: colors.brand },
    langText: { fontSize: 11, fontWeight: "600", color: colors.textMuted },
    langTextActive: { color: colors.brand, fontWeight: "700" },
    chatScroll: { padding: 14, paddingBottom: 24, gap: 12 },
    welcomeBox: {
      backgroundColor: colors.surface,
      borderRadius: 20,
      padding: 18,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      gap: 10,
      marginTop: 12,
    },
    welcomeIcon: {
      width: 52,
      height: 52,
      borderRadius: 16,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    welcomeTitle: { fontSize: 17, fontWeight: "800", color: colors.text, textAlign: "center" },
    welcomeSub: { fontSize: 12, color: colors.textMuted, textAlign: "center", lineHeight: 18 },
    chipsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 6 },
    suggestionChip: {
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 12,
      paddingVertical: 7,
      borderRadius: 12,
    },
    suggestionText: { fontSize: 12, fontWeight: "600", color: colors.text },
    msgContainer: { maxWidth: "94%" },
    msgUserWrap: { alignSelf: "flex-end" },
    msgAiWrap: { alignSelf: "flex-start", width: "100%" },
    bubble: { borderRadius: 18, padding: 13 },
    userBubble: { backgroundColor: colors.brand, borderBottomRightRadius: 4 },
    aiBubble: {
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      borderBottomLeftRadius: 4,
<<<<<<< HEAD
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
=======
      gap: 8,
    },
    msgText: { fontSize: 14, lineHeight: 20, color: colors.text, fontWeight: "500" },
    warnBox: { backgroundColor: colors.amberSoft, borderRadius: 10, padding: 8, gap: 3 },
    warnLine: { fontSize: 11, color: colors.amber, fontWeight: "600" },
    cardsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    miniCard: {
      flexGrow: 1,
      minWidth: "45%",
      backgroundColor: colors.ivory,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 2,
    },
    miniLabel: { fontSize: 10, fontWeight: "700", color: colors.textMuted, textTransform: "uppercase" },
    miniVal: { fontSize: 15, fontWeight: "800", color: colors.text },
    miniSub: { fontSize: 10, color: colors.textLight },
    tableBox: {
      backgroundColor: colors.ivory,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 10,
      gap: 6,
    },
    tableTitle: { fontSize: 12, fontWeight: "800", color: colors.text },
    tableHeaderRow: {
      flexDirection: "row",
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
      paddingBottom: 4,
      gap: 6,
    },
    tableHeaderCell: { flex: 1, fontSize: 10, fontWeight: "800", color: colors.textMuted },
    tableRow: {
      flexDirection: "row",
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
      paddingVertical: 4,
      gap: 6,
    },
    tableCell: { flex: 1, fontSize: 11, color: colors.text, fontWeight: "500" },
    retryBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      alignSelf: "flex-start",
      backgroundColor: colors.brandSoft,
      paddingHorizontal: 10,
      paddingVertical: 5,
      borderRadius: 8,
    },
    retryText: { fontSize: 12, fontWeight: "700", color: colors.brand },
    msgFooter: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      borderTopWidth: 1,
      borderTopColor: colors.divider,
      paddingTop: 6,
    },
    footerIconBtn: { flexDirection: "row", alignItems: "center", gap: 4 },
    footerIconLabel: { fontSize: 11, color: colors.textMuted, fontWeight: "600" },
    followupChip: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
      paddingHorizontal: 11,
      paddingVertical: 6,
      borderRadius: 99,
    },
    followupText: { fontSize: 11, fontWeight: "600", color: colors.brand },
    typingBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 8,
      paddingHorizontal: 12,
      paddingVertical: 8,
      backgroundColor: colors.surface,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.border,
      alignSelf: "flex-start",
    },
    typingText: { fontSize: 12, color: colors.textMuted, fontWeight: "600" },
    composerWrap: {
      flexDirection: "row",
      alignItems: "flex-end",
      gap: 8,
      padding: 10,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
<<<<<<< HEAD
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
=======
    micBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    textInput: {
      flex: 1,
      minHeight: 42,
      maxHeight: 100,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 20,
      paddingHorizontal: 14,
      paddingVertical: 10,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      fontSize: 14,
      color: colors.text,
    },
    sendBtn: {
<<<<<<< HEAD
      width: 40,
      height: 40,
      borderRadius: 12,
=======
      width: 42,
      height: 42,
      borderRadius: 21,
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
<<<<<<< HEAD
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
=======
    tabScroll: { padding: 16, gap: 12, paddingBottom: 32 },
    insightCard: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 4,
    },
    insightTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
    insightCat: { fontSize: 10, fontWeight: "800", color: colors.brand },
    insightMetric: { fontSize: 12, fontWeight: "800", color: colors.text },
    estimateBadge: {
      backgroundColor: colors.amberSoft,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: 6,
    },
    estimateText: { fontSize: 9, fontWeight: "800", color: colors.amber },
    insightTitle: { fontSize: 14, fontWeight: "700", color: colors.text },
    insightDesc: { fontSize: 12, color: colors.textMuted, lineHeight: 18 },
    emptyHint: { textAlign: "center", color: colors.textMuted, fontSize: 13, marginTop: 20 },
    memAddBox: {
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 14,
      gap: 8,
    },
    sectionTitle: { fontSize: 13, fontWeight: "800", color: colors.text },
    memInput: {
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 10,
      paddingHorizontal: 10,
      paddingVertical: 8,
      fontSize: 13,
      color: colors.text,
    },
    saveMemBtn: {
      backgroundColor: colors.brand,
      borderRadius: 10,
      paddingVertical: 10,
      alignItems: "center",
    },
    saveMemText: { color: "#fff", fontSize: 12, fontWeight: "700" },
>>>>>>> 7aa7df2650869f799f573f9317faef5c83486ce8
  });
