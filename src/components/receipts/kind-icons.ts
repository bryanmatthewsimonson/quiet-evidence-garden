import { FileText, Image, Mic, Video, Mail, File } from "lucide-react";
import type { ReceiptKind } from "@/lib/receipts/types";

export const KIND_ICON: Record<ReceiptKind, typeof FileText> = {
  text: FileText,
  image: Image,
  audio: Mic,
  video: Video,
  email: Mail,
  file: File,
};
