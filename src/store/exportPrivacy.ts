// Only already available, ordinary cloud messages may leave the client.
type RecordValue = Record<string, any>;
export function exportableChat(chat?: RecordValue): boolean {
  return (
    !!chat &&
    ["chatTypePrivate", "chatTypeBasicGroup", "chatTypeSupergroup"].includes(
      chat.type?.["@type"],
    ) &&
    chat.has_protected_content === false &&
    chat.message_auto_delete_time === 0
  );
}
export function exportableMessage(m: RecordValue, chat?: RecordValue): boolean {
  return (
    exportableChat(chat) &&
    m.chat_id === chat?.id &&
    m.can_be_saved === true &&
    !m.unsafe_ephemeral &&
    !m.ephemeral_content &&
    !m.ephemeral_message_id &&
    !m.receiver_id &&
    !m.has_protected_content &&
    !m.is_content_secret &&
    !m.self_destruct_type &&
    !m.content?.is_secret &&
    !m.self_destruct_in &&
    !m.auto_delete_in &&
    !m.ttl &&
    !m.ttl_expires_in &&
    !m.sending_state &&
    !m.scheduling_state &&
    [
      "messageText",
      "messagePhoto",
      "messageVideo",
      "messageVideoNote",
      "messageVoiceNote",
      "messageAnimation",
      "messageAudio",
      "messageDocument",
      "messageSticker",
      "messagePoll",
    ].includes(m.content?.["@type"])
  );
}
