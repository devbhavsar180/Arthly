import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Clipboard,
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
import { AiComparisonCard, MobileComparisonData } from "@/components/ai/AiComparisonCard";
import { useAuth } from "@/lib/auth-context";
import { formatCurrency, getTodayIso } from "@/lib/format";
import { sendInstantLocalNotification } from "@/lib/notifications";
import { speakText, stopSpeaking } from "@/lib/tts";
import { AppThemeColors, useTheme } from "@/lib/theme-context";
import { AIChatLanguage, AIConversation, AIMessage, TransactionType } from "@/types";

interface MobileTransactionDraft {
  title: string;
  amount: number;
  transaction_type: TransactionType;
  category_id: string | null;
  category_name: string;
  merchant_name?: string | null;
  transaction_date: string;
  payment_mode?: string | null;
  notes?: string | null;
  idempotency_key: string;
}

const MAX_QUESTIONS = 15;
const LIMIT_BANNER_TEXT =
  "You have reached the 15-message limit for this chat. Start a new chat to continue.";

const SUGGESTED_CARDS: { text: string; sub: string; icon: keyof typeof Ionicons.glyphMap }[] = [
  { text: "How much did I spend this month?", sub: "Live monthly total", icon: "wallet-outline" },
  { text: "Where is my money going?", sub: "Category breakdown", icon: "pie-chart-outline" },
  { text: "What is my highest spending category?", sub: "Top expense category", icon: "trending-up-outline" },
  { text: "Compare my monthly expenses.", sub: "This month vs last month", icon: "stats-chart-outline" },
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
  const { currencySymbol } = useAuth();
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

  // Native Text-to-Speech (expo-speech) state
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [autoSpeak, setAutoSpeak] = useState(false);

  // Inline Voice Transaction Entry + Draft Confirmation Card state
  const [voiceBarVisible, setVoiceBarVisible] = useState(false);
  const [voiceText, setVoiceText] = useState("");
  const [draftStatus, setDraftStatus] = useState<Record<string, "saved" | "cancelled">>({});
  const [confirmingDraftKey, setConfirmingDraftKey] = useState<string | null>(null);
  const draftLockRef = useRef<Set<string>>(new Set());

  const listRef = useRef<FlatList<AIMessage>>(null);

  const userQuestionCount = activeConv?.user_message_count ?? 0;
  const limitReached = Boolean(
    activeConv?.limit_reached || userQuestionCount >= MAX_QUESTIONS
  );

  // Load saved TTS auto-speak preference & clean up speech on unmount
  useEffect(() => {
    mobileApi
      .getNotificationPreferences()
      .then((p) => {
        if (typeof p.tts_auto_speak === "boolean") {
          setAutoSpeak(p.tts_auto_speak);
        }
      })
      .catch(() => {});

    return () => {
      stopSpeaking();
    };
  }, []);

  const handleToggleSpeak = useCallback(
    async (msg: AIMessage) => {
      if (speakingId === msg.id) {
        await stopSpeaking();
        setSpeakingId(null);
        return;
      }
      await speakText(msg.content, msg.language || "en", {
        onStart: () => setSpeakingId(msg.id),
        onDone: () => setSpeakingId((cur) => (cur === msg.id ? null : cur)),
        onError: () => setSpeakingId((cur) => (cur === msg.id ? null : cur)),
      });
    },
    [speakingId]
  );

  const handleToggleAutoSpeak = useCallback(async () => {
    const next = !autoSpeak;
    setAutoSpeak(next);
    if (!next) {
      await stopSpeaking();
      setSpeakingId(null);
    }
    mobileApi.updateNotificationPreferences({ tts_auto_speak: next }).catch(() => {});
  }, [autoSpeak]);

  const handleCopy = useCallback((text: string) => {
    try {
      Clipboard.setString(text);
    } catch {
      // ignore if deprecated Clipboard unavailable
    }
  }, []);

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
    stopSpeaking();
    setSpeakingId(null);
    setActiveConv(null);
    setMessages([]);
    setSelectedLang("en");
    setInput("");
    setErrorMsg("");
    setHistoryVisible(false);
  }, []);

  const handleOpenConversation = useCallback(async (id: string) => {
    stopSpeaking();
    setSpeakingId(null);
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

      stopSpeaking();
      setSpeakingId(null);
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
        if (autoSpeak) {
          speakText(res.assistant_message.content, res.assistant_message.language || "en", {
            onStart: () => setSpeakingId(res.assistant_message.id),
            onDone: () => setSpeakingId((cur) => (cur === res.assistant_message.id ? null : cur)),
            onError: () => setSpeakingId((cur) => (cur === res.assistant_message.id ? null : cur)),
          });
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
    [activeConv, autoSpeak, input, limitReached, refreshHistory, selectedLang]
  );

  const handleConfirmDraft = useCallback(
    async (draft: MobileTransactionDraft) => {
      if (draftLockRef.current.has(draft.idempotency_key)) return;
      if (draftStatus[draft.idempotency_key]) return;
      draftLockRef.current.add(draft.idempotency_key);
      setConfirmingDraftKey(draft.idempotency_key);
      try {
        let catId = draft.category_id;
        if (!catId) {
          const cats = await mobileApi.listCategories(draft.transaction_type);
          const match =
            cats.find((c) => c.name.toLowerCase() === draft.category_name.toLowerCase()) ||
            cats.find((c) => c.name.toLowerCase().includes("other")) ||
            cats[0];
          if (!match) {
            throw new Error("No matching category found.");
          }
          catId = match.id;
        }
        const saved = await mobileApi.createTransaction({
          transaction_type: draft.transaction_type,
          title: draft.title,
          amount: Number(draft.amount),
          category_id: catId,
          payment_mode: draft.transaction_type === "EXPENSE" ? draft.payment_mode || "Cash" : null,
          transaction_date: draft.transaction_date || getTodayIso(),
          notes: draft.notes || null,
        });
        setDraftStatus((prev) => ({ ...prev, [draft.idempotency_key]: "saved" }));
        sendInstantLocalNotification(
          saved.transaction_type === "INCOME" ? "Income Added" : "Expense Added",
          `${saved.title} — ${formatCurrency(saved.amount, currencySymbol)} (${saved.category_name}).`,
          "/notifications"
        ).catch(() => {});
        Alert.alert(
          "Saved",
          `Added "${saved.title}" (${formatCurrency(saved.amount, currencySymbol)}) under ${saved.category_name}.`
        );
      } catch (err) {
        draftLockRef.current.delete(draft.idempotency_key);
        Alert.alert(
          "Save Failed",
          err instanceof ApiError ? err.message : "Could not save transaction."
        );
      } finally {
        setConfirmingDraftKey(null);
      }
    },
    [currencySymbol, draftStatus]
  );

  const handleCancelDraft = useCallback((key: string) => {
    setDraftStatus((prev) => ({ ...prev, [key]: "cancelled" }));
  }, []);

  const renderMessage = useCallback(
    ({ item }: { item: AIMessage }) => {
      const isUser = item.role === "user";
      const isSpeaking = speakingId === item.id;
      const comparison = !isUser
        ? (item.metadata_json?.comparison as MobileComparisonData | undefined)
        : undefined;
      const draft = !isUser
        ? (item.metadata_json?.transaction_draft as MobileTransactionDraft | undefined)
        : undefined;
      const dState = draft ? draftStatus[draft.idempotency_key] : undefined;
      const isDraftSaving = draft ? confirmingDraftKey === draft.idempotency_key : false;

      return (
        <View
          style={[
            styles.msgRow,
            isUser ? styles.msgRowUser : styles.msgRowAssistant,
          ]}
        >
          {!isUser && (
            <View style={styles.aiAvatar}>
              <Ionicons name="sparkles" size={14} color="#fff" />
            </View>
          )}
          <View
            style={[
              styles.bubble,
              isUser ? styles.bubbleUser : styles.bubbleAssistant,
              (comparison || draft) ? { maxWidth: "89%", width: "89%" } : null,
            ]}
          >
            {!isUser && (
              <View style={styles.aiHeaderRow}>
                <Text style={styles.aiTagText}>Arthly AI</Text>
                <View style={styles.bubbleActions}>
                  <TouchableOpacity
                    onPress={() => handleToggleSpeak(item)}
                    style={[styles.speakBtn, isSpeaking && styles.speakBtnActive]}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                  >
                    <Ionicons
                      name={isSpeaking ? "stop" : "volume-high-outline"}
                      size={13}
                      color={isSpeaking ? colors.rose : colors.brand}
                    />
                    <Text
                      style={[
                        styles.speakBtnText,
                        isSpeaking && { color: colors.rose },
                      ]}
                    >
                      {isSpeaking ? "Stop" : "Listen"}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => handleCopy(item.content)}
                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                    style={styles.copyBtn}
                  >
                    <Ionicons name="copy-outline" size={13} color={colors.textLight} />
                  </TouchableOpacity>
                </View>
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

            {comparison && (
              <AiComparisonCard data={comparison} currencySymbol={currencySymbol} />
            )}

            {draft && (
              <View style={styles.draftCard}>
                <View style={styles.draftHeader}>
                  <Text style={styles.draftTitle}>Transaction Preview</Text>
                  <View
                    style={[
                      styles.draftTypePill,
                      draft.transaction_type === "INCOME"
                        ? { backgroundColor: colors.sage + "22" }
                        : { backgroundColor: colors.brandSoft },
                    ]}
                  >
                    <Text
                      style={[
                        styles.draftTypeText,
                        draft.transaction_type === "INCOME"
                          ? { color: colors.sage }
                          : { color: colors.brand },
                      ]}
                    >
                      {draft.transaction_type}
                    </Text>
                  </View>
                </View>

                <View style={styles.draftGrid}>
                  <View style={styles.draftCell}>
                    <Text style={styles.draftLabel}>Amount</Text>
                    <Text style={styles.draftValueBold}>
                      {formatCurrency(draft.amount, currencySymbol)}
                    </Text>
                  </View>
                  <View style={styles.draftCell}>
                    <Text style={styles.draftLabel}>Category</Text>
                    <Text style={styles.draftValue} numberOfLines={1}>
                      {draft.category_name}
                    </Text>
                  </View>
                  <View style={styles.draftCell}>
                    <Text style={styles.draftLabel}>Title / Merchant</Text>
                    <Text style={styles.draftValue} numberOfLines={1}>
                      {draft.title}
                    </Text>
                  </View>
                  <View style={styles.draftCell}>
                    <Text style={styles.draftLabel}>Date</Text>
                    <Text style={styles.draftValue}>
                      {draft.transaction_date === getTodayIso()
                        ? "Today"
                        : draft.transaction_date}
                    </Text>
                  </View>
                </View>

                {dState === "saved" ? (
                  <View style={styles.draftSavedBox}>
                    <Ionicons name="checkmark-circle" size={16} color={colors.sage} />
                    <Text style={styles.draftSavedText}>Added to your Arthly ledger!</Text>
                  </View>
                ) : dState === "cancelled" ? (
                  <Text style={styles.draftCancelledText}>Cancelled — not saved.</Text>
                ) : (
                  <View style={styles.draftBtnRow}>
                    <TouchableOpacity
                      disabled={isDraftSaving}
                      onPress={() => handleConfirmDraft(draft)}
                      style={[styles.draftConfirmBtn, isDraftSaving && { opacity: 0.6 }]}
                    >
                      <Ionicons name="checkmark-circle-outline" size={15} color="#fff" />
                      <Text style={styles.draftConfirmText}>
                        {isDraftSaving ? "Adding..." : "Confirm & Add"}
                      </Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      disabled={isDraftSaving}
                      onPress={() => handleCancelDraft(draft.idempotency_key)}
                      style={styles.draftCancelBtn}
                    >
                      <Text style={styles.draftCancelText}>Cancel</Text>
                    </TouchableOpacity>
                  </View>
                )}
              </View>
            )}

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
    [
      colors.brand,
      colors.brandSoft,
      colors.rose,
      colors.sage,
      colors.textLight,
      confirmingDraftKey,
      currencySymbol,
      draftStatus,
      handleCancelDraft,
      handleConfirmDraft,
      handleCopy,
      handleToggleSpeak,
      speakingId,
      styles,
    ]
  );

  return (
    <SafeAreaView style={styles.safe} edges={["top", "bottom"]}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.iconBtn}>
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
          onPress={handleToggleAutoSpeak}
          style={[styles.iconBtn, autoSpeak && styles.iconBtnActive]}
          accessibilityLabel="Toggle auto-speak AI answers"
        >
          <Ionicons
            name={autoSpeak ? "volume-high" : "volume-mute-outline"}
            size={18}
            color={autoSpeak ? colors.brand : colors.textMuted}
          />
        </TouchableOpacity>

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
              <Ionicons name="sparkles" size={30} color="#fff" />
            </View>
            <View style={styles.privatePill}>
              <Ionicons name="shield-checkmark-outline" size={12} color={colors.brand} />
              <Text style={styles.privatePillText}>Private · SQL-Backed Insights</Text>
            </View>
            <Text style={styles.welcomeTitle}>How can I help you today?</Text>
            <Text style={styles.welcomeSub}>
              Ask about monthly expenses, categories, Zepto/Uber/Rapido spend,
              or tap Listen on any reply to hear it spoken aloud.
            </Text>

            <View style={styles.suggestList}>
              {SUGGESTED_CARDS.map((card) => (
                <TouchableOpacity
                  key={card.text}
                  style={styles.suggestCard}
                  disabled={sending}
                  onPress={() => handleSend(card.text)}
                >
                  <View style={styles.suggestIconBox}>
                    <Ionicons name={card.icon} size={18} color={colors.brand} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.suggestText}>{card.text}</Text>
                    <Text style={styles.suggestSub}>{card.sub}</Text>
                  </View>
                  <Ionicons name="arrow-forward" size={16} color={colors.brand} />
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
            <View style={styles.aiAvatarSmall}>
              <Ionicons name="sparkles" size={11} color="#fff" />
            </View>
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
            <TouchableOpacity onPress={handleNewChat} style={styles.limitNewBtn}>
              <Ionicons name="add" size={16} color="#fff" />
              <Text style={styles.limitNewText}>New Chat</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Inline Voice Entry Composer (tap keyboard mic to dictate in EN / GU / HI) */}
        {voiceBarVisible && (
          <View style={styles.voiceSheet}>
            <View style={styles.voiceSheetHeader}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Ionicons name="mic" size={16} color={colors.rose} />
                <Text style={styles.voiceSheetTitle}>Voice Transaction Entry</Text>
              </View>
              <TouchableOpacity
                onPress={() => {
                  setVoiceBarVisible(false);
                  setVoiceText("");
                }}
              >
                <Text style={styles.voiceCancelLink}>Cancel</Text>
              </TouchableOpacity>
            </View>
            <Text style={styles.voiceHint}>
              Tap your keyboard mic and speak naturally — e.g. &quot;Add 30 rupees in food expense&quot; or &quot;મેં આજે 100 રૂપિયા ખાવામાં ખર્ચ્યા&quot;.
            </Text>
            <TextInput
              style={styles.voiceInput}
              value={voiceText}
              onChangeText={setVoiceText}
              autoFocus
              placeholder="Dictate or type your transaction..."
              placeholderTextColor={colors.textLight}
              multiline
            />
            <TouchableOpacity
              disabled={!voiceText.trim() || sending || limitReached}
              onPress={() => {
                const spoken = voiceText.trim();
                setVoiceBarVisible(false);
                setVoiceText("");
                handleSend(spoken);
              }}
              style={[
                styles.voiceSendBtn,
                (!voiceText.trim() || sending || limitReached) && styles.btnDisabled,
              ]}
            >
              <Ionicons name="sparkles" size={15} color="#fff" />
              <Text style={styles.voiceSendText}>Prepare Transaction Preview</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Input Bar */}
        <View style={styles.inputBar}>
          <TouchableOpacity
            onPress={() => router.push("/screenshot-import")}
            style={styles.scanBtn}
          >
            <Ionicons name="scan-outline" size={19} color={colors.brand} />
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => {
              if (limitReached) {
                setErrorMsg(LIMIT_BANNER_TEXT);
                return;
              }
              setVoiceBarVisible((v) => !v);
            }}
            style={[styles.scanBtn, voiceBarVisible && styles.scanBtnActive]}
          >
            <Ionicons
              name={voiceBarVisible ? "mic" : "mic-outline"}
              size={19}
              color={voiceBarVisible ? "#fff" : colors.brand}
            />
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

            <TouchableOpacity onPress={handleNewChat} style={styles.modalNewBtn}>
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
      gap: 7,
      paddingHorizontal: 12,
      paddingVertical: 10,
      backgroundColor: colors.surface,
      borderBottomWidth: 1,
      borderBottomColor: colors.border,
    },
    iconBtn: {
      width: 35,
      height: 35,
      borderRadius: 10,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    iconBtnActive: {
      backgroundColor: colors.brandSoft,
      borderColor: colors.brand,
    },
    newChatBtn: {
      width: 35,
      height: 35,
      borderRadius: 10,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    headerTitle: { fontSize: 15, fontWeight: "800", color: colors.text },
    headerSub: { fontSize: 10.5, color: colors.textMuted },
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
      width: 62,
      height: 62,
      borderRadius: 20,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 12,
      shadowColor: colors.brand,
      shadowOpacity: 0.35,
      shadowOffset: { width: 0, height: 6 },
      shadowRadius: 10,
      elevation: 6,
    },
    privatePill: {
      flexDirection: "row",
      alignItems: "center",
      gap: 5,
      paddingHorizontal: 10,
      paddingVertical: 4,
      borderRadius: 99,
      backgroundColor: colors.brandSoft,
      marginBottom: 10,
    },
    privatePillText: {
      fontSize: 11,
      fontWeight: "700",
      color: colors.brand,
    },
    welcomeTitle: {
      fontSize: 23,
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
    suggestList: { width: "100%", gap: 10 },
    suggestCard: {
      flexDirection: "row",
      alignItems: "center",
      gap: 12,
      paddingHorizontal: 14,
      paddingVertical: 13,
      borderRadius: 16,
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.border,
    },
    suggestIconBox: {
      width: 36,
      height: 36,
      borderRadius: 11,
      backgroundColor: colors.brandSoft,
      alignItems: "center",
      justifyContent: "center",
    },
    suggestText: {
      fontSize: 13,
      fontWeight: "700",
      color: colors.text,
    },
    suggestSub: {
      fontSize: 11,
      color: colors.textMuted,
      marginTop: 1,
    },
    messagesList: { padding: 14, gap: 12 },
    msgRow: { flexDirection: "row", alignItems: "flex-end", gap: 7 },
    msgRowUser: { justifyContent: "flex-end" },
    msgRowAssistant: { justifyContent: "flex-start" },
    aiAvatar: {
      width: 28,
      height: 28,
      borderRadius: 10,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 2,
    },
    aiAvatarSmall: {
      width: 22,
      height: 22,
      borderRadius: 8,
      backgroundColor: colors.brand,
      alignItems: "center",
      justifyContent: "center",
    },
    bubble: { maxWidth: "82%", borderRadius: 18, padding: 12 },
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
    aiHeaderRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      marginBottom: 6,
      paddingBottom: 6,
      borderBottomWidth: 1,
      borderBottomColor: colors.divider,
      gap: 8,
    },
    aiTagText: { fontSize: 11, fontWeight: "800", color: colors.brand },
    bubbleActions: { flexDirection: "row", alignItems: "center", gap: 6 },
    speakBtn: {
      flexDirection: "row",
      alignItems: "center",
      gap: 3,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: 99,
      backgroundColor: colors.brandSoft,
    },
    speakBtnActive: {
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.rose,
    },
    speakBtnText: { fontSize: 10, fontWeight: "700", color: colors.brand },
    copyBtn: { padding: 3 },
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
      paddingVertical: 8,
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
      gap: 7,
      paddingHorizontal: 10,
      paddingVertical: 10,
      backgroundColor: colors.surface,
      borderTopWidth: 1,
      borderTopColor: colors.border,
    },
    scanBtn: {
      width: 38,
      height: 38,
      borderRadius: 11,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      alignItems: "center",
      justifyContent: "center",
    },
    scanBtnActive: {
      backgroundColor: colors.rose,
      borderColor: colors.rose,
    },
    voiceSheet: {
      marginHorizontal: 10,
      marginBottom: 6,
      backgroundColor: colors.surface,
      borderRadius: 16,
      borderWidth: 1,
      borderColor: colors.brand,
      padding: 12,
      gap: 8,
    },
    voiceSheetHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    voiceSheetTitle: { fontSize: 13, fontWeight: "800", color: colors.text },
    voiceCancelLink: { fontSize: 12, fontWeight: "700", color: colors.rose },
    voiceHint: { fontSize: 11, color: colors.textMuted, lineHeight: 15 },
    voiceInput: {
      minHeight: 54,
      maxHeight: 96,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: 14,
      color: colors.text,
      textAlignVertical: "top",
    },
    voiceSendBtn: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 6,
      backgroundColor: colors.brand,
      borderRadius: 11,
      paddingVertical: 10,
    },
    voiceSendText: { fontSize: 12, fontWeight: "700", color: "#fff" },
    draftCard: {
      marginTop: 10,
      backgroundColor: colors.ivory,
      borderRadius: 14,
      borderWidth: 1,
      borderColor: colors.brand + "55",
      padding: 11,
      gap: 8,
    },
    draftHeader: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
    },
    draftTitle: { fontSize: 12, fontWeight: "800", color: colors.text },
    draftTypePill: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: 99 },
    draftTypeText: { fontSize: 9, fontWeight: "800", textTransform: "uppercase" },
    draftGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    draftCell: {
      width: "48%",
      backgroundColor: colors.surface,
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      padding: 8,
    },
    draftLabel: { fontSize: 9, fontWeight: "700", color: colors.textLight },
    draftValueBold: { fontSize: 14, fontWeight: "800", color: colors.text, marginTop: 1 },
    draftValue: { fontSize: 11, fontWeight: "700", color: colors.text, marginTop: 1 },
    draftBtnRow: { flexDirection: "row", gap: 8 },
    draftConfirmBtn: {
      flex: 1,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: 5,
      backgroundColor: colors.sage,
      borderRadius: 10,
      paddingVertical: 9,
    },
    draftConfirmText: { fontSize: 12, fontWeight: "800", color: "#fff" },
    draftCancelBtn: {
      paddingHorizontal: 14,
      justifyContent: "center",
      alignItems: "center",
      borderRadius: 10,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surface,
    },
    draftCancelText: { fontSize: 12, fontWeight: "700", color: colors.textMuted },
    draftSavedBox: {
      flexDirection: "row",
      alignItems: "center",
      gap: 6,
      backgroundColor: colors.sage + "18",
      borderRadius: 10,
      padding: 8,
    },
    draftSavedText: { fontSize: 11, fontWeight: "700", color: colors.sage },
    draftCancelledText: { fontSize: 11, fontWeight: "600", color: colors.textLight },
    input: {
      flex: 1,
      maxHeight: 96,
      minHeight: 38,
      backgroundColor: colors.ivory,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: 12,
      paddingHorizontal: 12,
      paddingVertical: 8,
      fontSize: 14,
      color: colors.text,
    },
    sendBtn: {
      width: 38,
      height: 38,
      borderRadius: 11,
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
