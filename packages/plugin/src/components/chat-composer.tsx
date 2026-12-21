import type { ReactNode } from "react"
import { Button, Flex, Input } from "@iotabox/ui"
import { useState } from "react"
import styles from "../qq.module.css"

export function ChatComposer({ onSend, sending }: Readonly<{
  onSend: (text: string) => Promise<boolean>
  sending: boolean
}>): ReactNode {
  const [text, setText] = useState("")

  const submit = async (): Promise<void> => {
    const content = text.trim()
    if (content === "" || sending)
      return
    const sent = await onSend(content)
    if (sent)
      setText("")
  }

  return (
    <Flex gap={2} align="center" className={styles.composer}>
      <Input
        id="qq-composer"
        value={text}
        placeholder="输入消息, Enter 发送"
        disabled={sending}
        onChange={setText}
        onKeyDown={(key) => {
          if (key === "Enter")
            void submit()
        }}
        className={styles.composerInput}
      />
      <Button color="primary" disabled={sending || text.trim() === ""} onClick={() => void submit()}>
        发送
      </Button>
    </Flex>
  )
}
