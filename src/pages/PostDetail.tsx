import { useState, useRef } from "react";
import { useParams, useNavigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import {
  ArrowLeft, ChevronLeft, ChevronRight, Calendar, Hash, MessageSquare, Image as ImageIcon,
  Check, FileEdit, AlertTriangle, Save, Upload, Sparkles, X, Trash2, Pencil, Copy, CheckCircle2,
  Lock, Tag,
  Mail,
} from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { Database } from "@/integrations/supabase/types";
import { getContentCategory } from "@/lib/workflowUtils";
import { compressImage } from "@/lib/imageUtils";
import { cn } from "@/lib/utils";
import { PlatformBadge } from "@/components/PlatformBadge";
import ApprovalActions from "@/components/ApprovalActions";
import ImageLightbox from "@/components/ImageLightbox";
import MediaThumb from "@/components/MediaThumb";
import WorkflowCardDialog from "@/components/WorkflowCardDialog";

type ApprovalType = Database["public"]["Enums"]["approval_type"];
type PostImage = Database["public"]["Tables"]["post_images"]["Row"];

const PLATFORM_LABELS: Record<string, string> = {
  instagram: "Instagram",
  facebook: "Facebook",
  linkedin: "LinkedIn",
  google: "Google",
  email: "Email",
  tiktok: "TikTok",
  design_notes: "Design",
};


export default function PostDetail() {
  const { postId } = useParams<{ postId: string }>();
  const navigate = useNavigate();
  const location = useLocation();
  const { profile, isSSRole, isSSAdmin, isSSTeam, isSSManager, isClientAdmin, isClientAssistant } = useAuth();
  const queryClient = useQueryClient();

  // Derive the back destination from the current URL path so the back button
  // always returns to whichever list the user navigated from (/workflow,
  // /approvals, /pipeline, etc.).
  const backPath = (() => {
    const path = location.pathname;
    if (path.startsWith("/workflow/")) return "/workflow";
    if (path.startsWith("/approvals/")) return "/approvals";
    if (path.startsWith("/pipeline/")) return "/pipeline";
    // Fallback: use role-based default
    return isSSRole ? "/approvals" : "/pipeline";
  })();

  const [commentText, setCommentText] = useState("");
  const [commentIsInternal, setCommentIsInternal] = useState(false);
  const [commentMentions, setCommentMentions] = useState<string[]>([]);
  const [internalNotes, setInternalNotes] = useState<string | null>(null);
  const [approvalDialog, setApprovalDialog] = useState<ApprovalType | null>(null);
  const [activePlatformTabState, setActivePlatformTab] = useState("");
  const [approvalNote, setApprovalNote] = useState("");
  const [lightboxVersion, setLightboxVersion] = useState<any>(null);
  const [deleteDialog, setDeleteDialog] = useState(false);
  const [designCompleteDialog, setDesignCompleteDialog] = useState(false);

  // Design tab copy state
  const [copiedJsonPrompt, setCopiedJsonPrompt] = useState(false);

  // Editable caption state
  const [editingCaption, setEditingCaption] = useState(false);
  const [captionDraft, setCaptionDraft] = useState("");
  const [savingCaption, setSavingCaption] = useState(false);
  const captionTextareaRef = useRef<HTMLTextAreaElement>(null);

  // Image lightbox / delete state
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);
  const [deleteImageDialog, setDeleteImageDialog] = useState<PostImage | null>(null);

  // Edit dialog state
  const [editDialogOpen, setEditDialogOpen] = useState(false);

  // Fetch SS users + agents for tag selector and edit dialog
  const { data: ssUsers = [] } = useQuery({
    queryKey: ["ss-users"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("user_roles")
        .select("user_id, role, users:user_id(id, name, email)")
        .in("role", ["ss_admin", "ss_producer", "ss_ops", "ss_team", "ss_agent"]);
      if (error) return [];
      const seen = new Set<string>();
      return (data || []).filter((r: any) => {
        if (seen.has(r.user_id)) return false;
        seen.add(r.user_id);
        return true;
      }).map((r: any) => ({ ...r.users, isAgent: r.role === "ss_agent" }));
    },
  });

  // Fetch post
  const { data: post, isLoading } = useQuery({
    queryKey: ["post-detail", postId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("posts")
        .select("*, clients(name, assistants_can_approve)")
        .eq("id", postId!)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!postId,
  });

  // The client's own users, so the team can tag them and they get the comment email.
  const { data: clientUsers = [] } = useQuery({
    queryKey: ["client-users", post?.client_id],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("users")
        .select("id, name, email")
        .eq("client_id", post!.client_id);
      if (error) return [];
      return (data || []).map((u: any) => ({ ...u, isClient: true }));
    },
    enabled: isSSRole && !!post?.client_id,
  });
  const taggable = [...ssUsers, ...clientUsers];


  // Fetch versions
  const { data: versions = [] } = useQuery({
    queryKey: ["post-versions", postId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("post_versions")
        .select("*, users:created_by_user_id(name)")
        .eq("post_id", postId!)
        .order("version_number", { ascending: true });
      if (error) throw error;
      return data || [];
    },
    enabled: !!postId,
  });

  // Fetch comments
  const { data: comments = [] } = useQuery({
    queryKey: ["post-comments", postId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("comments")
        .select("*, users:user_id(name, email)")
        .eq("post_id", postId!)
        .order("created_at", { ascending: true });
      if (error) throw error;
      return data || [];
    },
    enabled: !!postId,
  });

  // Fetch approvals
  const { data: approvals = [] } = useQuery({
    queryKey: ["post-approvals", postId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("approvals")
        .select("*, users:user_id(name, email)")
        .eq("post_id", postId!)
        .order("created_at", { ascending: false });
      if (error) throw error;
      return data || [];
    },
    enabled: !!postId,
  });

  // Fetch post images
  const { data: postImages = [] } = useQuery({
    queryKey: ["post-images", postId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("post_images")
        .select("id, post_id, storage_path, url, platform, position, alt_text, created_at")
        .eq("post_id", postId!)
        .order("position", { ascending: true });
      if (error) throw error;
      return (data || []) as PostImage[];
    },
    enabled: !!postId,
  });

  // Add comment
  const addComment = useMutation({
    mutationFn: async () => {
      if (!profile) throw new Error("Not logged in");
      const { data: inserted, error } = await supabase
        .from("comments")
        .insert({
          post_id: postId!,
          user_id: profile.id,
          body: commentText,
          is_internal: commentIsInternal,
          mentions: commentMentions,
        } as any)
        .select("id")
        .single();
      if (error) throw error;
      // Email the client (or the team, when a client wrote it). Never blocks the comment.
      if (inserted?.id && (!commentIsInternal || commentMentions.length > 0)) {
        supabase.functions
          .invoke("send-comment-email", { body: { comment_id: inserted.id } })
          .then(({ error: fnError }) => {
            if (fnError) console.warn("Comment email failed (non-blocking):", fnError);
          });
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["post-comments", postId] });
      setCommentText("");
      setCommentMentions([]);
      setCommentIsInternal(false);
      toast.success(commentIsInternal ? "Internal note added" : "Comment added");
    },
    onError: () => toast.error("Failed to add comment"),
  });

  // Save internal notes
  const saveNotes = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("posts")
        .update({ internal_notes: internalNotes } as any)
        .eq("id", postId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      toast.success("Internal notes saved");
    },
    onError: () => toast.error("Failed to save notes"),
  });

  // Save platform caption
  const savePlatformCaption = async (platform: string, newCaption: string) => {
    if (!post) return;
    setSavingCaption(true);
    try {
      // Re-fetch the latest platform_content from the DB to avoid clobbering concurrent edits
      const { data: freshPost, error: fetchError } = await supabase
        .from("posts")
        .select("platform_content")
        .eq("id", postId!)
        .single();
      if (fetchError) throw fetchError;

      const existing = ((freshPost as any).platform_content as Record<string, any>) ?? {};
      const updated = {
        ...existing,
        [platform]: {
          ...existing[platform],
          caption: newCaption,
        },
      };
      const { error } = await supabase
        .from("posts")
        .update({ platform_content: updated } as any)
        .eq("id", postId!);
      if (error) throw error;
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      setEditingCaption(false);
      toast.success("Caption saved");
    } catch {
      toast.error("Failed to save caption");
    } finally {
      setSavingCaption(false);
    }
  };

  // Submit approval
  const submitApproval = useMutation({
    mutationFn: async () => {
      if (!profile || !approvalDialog) throw new Error("Missing data");
      const { error: approvalError } = await supabase.from("approvals").insert({
        post_id: postId!,
        user_id: profile.id,
        type: approvalDialog,
        note: approvalNote || null,
      });
      if (approvalError) throw approvalError;

      const newStatus = approvalDialog === "request_changes" ? "request_changes" : "approved";
      const { error: updateError } = await supabase
        .from("posts")
        .update({ status_column: newStatus })
        .eq("id", postId!);
      if (updateError) throw updateError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      queryClient.invalidateQueries({ queryKey: ["post-approvals", postId] });
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      setApprovalDialog(null);
      setApprovalNote("");
      toast.success(
        approvalDialog === "request_changes"
          ? "Changes requested"
          : "Post approved!"
      );
    },
    onError: () => toast.error("Failed to submit approval"),
  });

  // Mark design complete → send to Corey for review
  const COREY_USER_ID = "6cd3d0da-0cbc-4bd5-b428-9f997218f5c2";
  const markDesignComplete = useMutation({
    mutationFn: async () => {
      const { error } = await supabase
        .from("posts")
        .update({
          status_column: "corey_review" as any,
          reviewer_user_id: COREY_USER_ID,
        })
        .eq("id", postId!);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      queryClient.invalidateQueries({ queryKey: ["posts"] });
      setDesignCompleteDialog(false);
      toast.success("Sent to Corey for review!");
    },
    onError: () => toast.error("Failed to update post status"),
  });

  // Delete post
  const deletePost = useMutation({
    mutationFn: async () => {
      if (post?.status_column === "published" || post?.status_column === "sent") {
        throw new Error("Cannot delete a published or sent post.");
      }
      // Remove all images from storage and post_images table
      for (const img of postImages) {
        await supabase.storage.from("creative-assets").remove([img.storage_path]);
        await supabase.from("post_images").delete().eq("id", img.id);
      }
      const { error } = await supabase.from("posts").delete().eq("id", postId!);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Post deleted");
      navigate(backPath);
    },
    onError: (e: Error) => toast.error(e.message || "Failed to delete post"),
  });

  // Mark as Posted / Sent — for ss_admin and ss_manager
  const markPosted = useMutation({
    mutationFn: async () => {
      const isEmail = getContentCategory(post?.content_type) === "email";
      const newStatus = isEmail ? "sent" : "published";
      const { error } = await supabase
        .from("posts")
        .update({ status_column: newStatus as any })
        .eq("id", postId!);
      if (error) throw error;
      return isEmail;
    },
    onSuccess: (isEmail) => {
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      queryClient.invalidateQueries({ queryKey: ["workflow-posts"] });
      queryClient.invalidateQueries({ queryKey: ["pipeline-posts"] });
      queryClient.invalidateQueries({ queryKey: ["client-pipeline-posts"] });
      toast.success(isEmail ? "Email marked as sent" : "Post marked as published");
    },
    onError: (err: any) => {
      console.error("markPosted error:", err);
      toast.error(err?.message || err?.details || JSON.stringify(err) || "Failed to update status");
    },
  });

  // Upload new version
  const [uploadingImage, setUploadingImage] = useState(false);
  const [deletingImageId, setDeletingImageId] = useState<string | null>(null);
  const [activeImageIdx, setActiveImageIdx] = useState(0);
  const [swipeStartX, setSwipeStartX] = useState(0);
  const [uploadingVersion, setUploadingVersion] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  // Upload images to post_images table
  const uploadImages = async (files: FileList) => {
    if (!profile || !postId) return;
    setUploadingImage(true);
    try {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const compressed = await compressImage(file);
        const ext = compressed.name.split(".").pop();
        const fileName = `${crypto.randomUUID()}.${ext}`;
        const storagePath = `post-images/${postId}/${fileName}`;

        const { error: uploadError } = await supabase.storage
          .from("creative-assets")
          .upload(storagePath, compressed);
        if (uploadError) throw uploadError;

        const { data: urlData } = supabase.storage
          .from("creative-assets")
          .getPublicUrl(storagePath);

        const nextPosition = postImages.length + i;

        const { error: insertError } = await supabase
          .from("post_images")
          .insert({
            post_id: postId,
            storage_path: storagePath,
            url: urlData.publicUrl,
            position: nextPosition,
            created_by_user_id: profile.id,
          });
        if (insertError) throw insertError;

        // Dual-write: keep creative_url pointing to the first (primary) image
        if (nextPosition === 0) {
          await supabase.from("posts")
            .update({ creative_url: urlData.publicUrl })
            .eq("id", postId);
        }
      }
      queryClient.invalidateQueries({ queryKey: ["post-images", postId] });
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      toast.success(files.length > 1 ? `${files.length} images uploaded` : "Image uploaded");
    } catch {
      toast.error("Failed to upload image");
    } finally {
      setUploadingImage(false);
    }
  };

  // Delete an image from post_images — returns true on success, false on failure
  const deleteImage = async (img: Pick<PostImage, "id" | "storage_path" | "url">): Promise<boolean> => {
    setDeletingImageId(img.id);
    try {
      await supabase.storage.from("creative-assets").remove([img.storage_path]);

      const { error } = await supabase
        .from("post_images")
        .delete()
        .eq("id", img.id);
      if (error) throw error;

      // Dual-write: if this was the primary image, update creative_url to next or null
      if (post?.creative_url === img.url) {
        const remaining = postImages.filter(i => i.id !== img.id);
        const nextUrl = remaining.length > 0 ? remaining[0].url : null;
        await supabase.from("posts")
          .update({ creative_url: nextUrl })
          .eq("id", postId!);
      }

      queryClient.invalidateQueries({ queryKey: ["post-images", postId] });
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      toast.success("Image removed");
      return true;
    } catch {
      toast.error("Failed to remove image");
      return false;
    } finally {
      setDeletingImageId(null);
    }
  };

  const uploadNewVersion = async (file: File, caption?: string, hashtags?: string) => {
    if (!profile || !postId) return;
    setUploadingVersion(true);
    try {
      const compressed = await compressImage(file);
      const ext = compressed.name.split(".").pop();
      const path = `${postId}/v${versions.length + 1}.${ext}`;
      const { error: uploadError } = await supabase.storage
        .from("creative-assets")
        .upload(path, compressed);
      if (uploadError) throw uploadError;

      const { data: urlData } = supabase.storage
        .from("creative-assets")
        .getPublicUrl(path);

      const { error: versionError } = await supabase.from("post_versions").insert({
        post_id: postId,
        version_number: versions.length + 1,
        creative_url: urlData.publicUrl,
        caption: caption || null,
        hashtags: hashtags || null,
        created_by_user_id: profile.id,
      });
      if (versionError) throw versionError;

      // Update post with latest version data
      await supabase.from("posts").update({
        creative_url: urlData.publicUrl,
        ...(caption ? { caption } : {}),
        ...(hashtags ? { hashtags } : {}),
      }).eq("id", postId);

      queryClient.invalidateQueries({ queryKey: ["post-versions", postId] });
      queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
      toast.success(`Version ${versions.length + 1} uploaded`);
    } catch {
      toast.error("Failed to upload version");
    } finally {
      setUploadingVersion(false);
    }
  };

  if (isLoading) {
    return <div className="p-6"><p className="text-muted-foreground">Loading post...</p></div>;
  }

  if (!post) {
    return <div className="p-6"><p className="text-muted-foreground">Post not found.</p></div>;
  }

  const latestApproval = approvals[0];
  const canApprove = isClientAdmin || (isClientAssistant && (post as any).clients?.assistants_can_approve);
  const isApprovalStatus = post.status_column === "client_approval";

  const platformContent = (post as any).platform_content as Record<string, any> | null;
  const platformTabs = platformContent && Object.keys(platformContent).length > 0
    ? Object.keys(platformContent)
    : [];

  // Notes tab — show only when at least one notes field is non-empty
  const hasRenderableValue = (value: unknown): boolean => {
    if (value === null || value === undefined) return false;
    if (typeof value === "string") return value.trim().length > 0;
    if (Array.isArray(value)) return value.length > 0;
    if (typeof value === "object") return Object.keys(value as object).length > 0;
    return false;
  };

  const postNotes        = (post as any).notes        as string | null | undefined;
  const postDesignNotes  = (post as any).design_notes as string | null | undefined;
  const postDesignPrompts = (post as any).design_prompts as unknown;
  const hasNotes = !!(
    hasRenderableValue(postNotes) ||
    (isSSRole && hasRenderableValue(postDesignNotes)) ||
    (isSSRole && hasRenderableValue(postDesignPrompts))
  );
  const allTabs = hasNotes ? [...platformTabs, "notes"] : platformTabs;

  const effectiveTab = activePlatformTabState && allTabs.includes(activePlatformTabState)
    ? activePlatformTabState
    : allTabs[0] ?? "";

  return (
    <div className="p-6 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <Button variant="ghost" size="icon" onClick={() => navigate(backPath)}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="flex-1 min-w-0">
          <h2 className="text-2xl font-bold text-foreground truncate">{post.title}</h2>
          <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
            <span className="text-sm text-muted-foreground">{(post as any).clients?.name}</span>
            {post.platform ? (
              post.platform.split(",").map((p: string) => (
                <PlatformBadge key={p} platform={p.trim()} />
              ))
            ) : (
              <span className="text-sm text-muted-foreground">No platform</span>
            )}
          </div>
        </div>
        {isSSRole && (
          <Button
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setEditDialogOpen(true)}
          >
            <Pencil className="h-4 w-4" />
            Edit
          </Button>
        )}
        {(isSSAdmin || isSSManager) && ["approved", "ready_to_schedule", "scheduled", "ready_to_send", "ready_for_client_batch"].includes(post.status_column) && (
          <Button
            size="sm"
            className="gap-1.5 bg-green-600 hover:bg-green-700 text-white"
            onClick={() => markPosted.mutate()}
            disabled={markPosted.isPending}
          >
            <CheckCircle2 className="h-4 w-4" />
            {getContentCategory(post.content_type) === "email" ? "Mark as Sent" : "Mark as Posted"}
          </Button>
        )}
        {isSSAdmin && (
          <Button
            variant="outline"
            size="sm"
            className="border-destructive text-destructive hover:bg-destructive/10"
            onClick={() => setDeleteDialog(true)}
          >
            <Trash2 className="h-4 w-4 mr-1.5" />
            Delete
          </Button>
        )}
        {latestApproval && (
          <Badge
            className={
              latestApproval.type === "approve"
                ? "bg-green-100 text-green-800"
                : latestApproval.type === "approve_with_notes"
                ? "bg-blue-100 text-blue-800"
                : "bg-orange-100 text-orange-800"
            }
          >
            {latestApproval.type === "approve"
              ? "Approved"
              : latestApproval.type === "approve_with_notes"
              ? "Approved w/ Notes"
              : "Changes Requested"}
          </Badge>
        )}
      </div>

      {((isSSAdmin && post.status_column === "corey_review") ||
        (canApprove && post.status_column === "client_approval")) && (
        <ApprovalActions
          postId={post.id}
          postTitle={post.title}
          currentStatus={post.status_column}
          contentType={post.content_type}
        />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Main Content */}
        <div className="lg:col-span-2 space-y-6">
          {/* Creative — multi-image manager */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <CardTitle className="text-base">Creative</CardTitle>
              {isSSRole && (
                <label className="cursor-pointer">
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*,video/*"
                    multiple
                    disabled={uploadingImage}
                    onChange={(e) => {
                      if (e.target.files?.length) uploadImages(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <Button variant="outline" size="sm" asChild disabled={uploadingImage}>
                    <span>
                      <Upload className="h-3 w-3 mr-1" />
                      {uploadingImage ? "Uploading..." : "Add Image"}
                    </span>
                  </Button>
                </label>
              )}
            </CardHeader>
            <CardContent
              className={cn("p-4 pt-0 relative transition-colors", isSSRole && isDragOver && "bg-primary/5 rounded-b-xl")}
              onDragOver={isSSRole ? (e) => { e.preventDefault(); setIsDragOver(true); } : undefined}
              onDragLeave={isSSRole ? () => setIsDragOver(false) : undefined}
              onDrop={isSSRole ? (e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (e.dataTransfer.files?.length) uploadImages(e.dataTransfer.files);
              } : undefined}
            >
              {isSSRole && isDragOver && (
                <div className="absolute inset-0 z-10 rounded-b-xl border-2 border-dashed border-primary/50 bg-primary/5 flex items-center justify-center pointer-events-none">
                  <p className="text-sm font-medium text-primary">Drop to upload</p>
                </div>
              )}
              {postImages.length > 0 ? (
                isSSRole ? (
                  /* SS: editable grid with lightbox + delete controls */
                  <div className={cn(
                    "gap-2",
                    postImages.length === 1 ? "flex" : "grid grid-cols-2"
                  )}>
                    {postImages.map((img, idx) => (
                      <div key={img.id} className="relative group">
                        <button
                          type="button"
                          className={cn(
                            "relative block w-full p-0 border-0 bg-transparent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg",
                            postImages.length === 1 ? "" : "aspect-square"
                          )}
                          onClick={() => setLightboxIndex(idx)}
                          aria-label={img.alt_text ? `View full size: ${img.alt_text}` : "View full size image"}
                        >
                          <MediaThumb
                            url={img.url}
                            alt={img.alt_text}
                            className={cn(
                              "rounded-lg object-cover w-full",
                              postImages.length === 1 ? "max-h-[500px] object-contain" : "aspect-square"
                            )}
                          />
                        </button>
                        {(isSSAdmin || isSSTeam) && (
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); setDeleteImageDialog(img); }}
                            disabled={deletingImageId === img.id}
                            className="absolute top-1.5 right-1.5 h-6 w-6 rounded-full bg-black/60 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity disabled:opacity-50"
                            title="Delete image"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        )}
                        {idx === 0 && postImages.length > 1 && (
                          <span className="absolute bottom-1.5 left-1.5 text-[10px] bg-black/60 text-white px-1.5 py-0.5 rounded">
                            Primary
                          </span>
                        )}
                        {img.platform && (
                          <span className="absolute top-1.5 left-1.5 text-[10px] bg-black/60 text-white px-1.5 py-0.5 rounded capitalize">
                            {img.platform}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  /* Client: swipeable gallery with lightbox */
                  <div
                    className="relative select-none"
                    onTouchStart={(e) => setSwipeStartX(e.touches[0].clientX)}
                    onTouchEnd={(e) => {
                      const delta = swipeStartX - e.changedTouches[0].clientX;
                      if (delta > 50) setActiveImageIdx(i => Math.min(postImages.length - 1, i + 1));
                      if (delta < -50) setActiveImageIdx(i => Math.max(0, i - 1));
                    }}
                  >
                    <button
                      type="button"
                      className="relative block w-full p-0 border-0 bg-transparent cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-lg"
                      onClick={() => setLightboxIndex(Math.min(activeImageIdx, postImages.length - 1))}
                      aria-label={postImages[Math.min(activeImageIdx, postImages.length - 1)]?.alt_text
                        ? `View full size: ${postImages[Math.min(activeImageIdx, postImages.length - 1)].alt_text}`
                        : "View full size image"}
                    >
                      <MediaThumb
                        url={postImages[Math.min(activeImageIdx, postImages.length - 1)]?.url}
                        alt={postImages[Math.min(activeImageIdx, postImages.length - 1)]?.alt_text}
                        className="w-full rounded-lg object-contain max-h-[500px]"
                      />
                    </button>
                    {postImages.length > 1 && (
                      <>
                        <button
                          type="button"
                          onClick={() => setActiveImageIdx(i => Math.max(0, i - 1))}
                          disabled={activeImageIdx === 0}
                          className="absolute left-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-black/50 text-white flex items-center justify-center transition-opacity disabled:opacity-20 hover:bg-black/70"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveImageIdx(i => Math.min(postImages.length - 1, i + 1))}
                          disabled={activeImageIdx === postImages.length - 1}
                          className="absolute right-2 top-1/2 -translate-y-1/2 h-8 w-8 rounded-full bg-black/50 text-white flex items-center justify-center transition-opacity disabled:opacity-20 hover:bg-black/70"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                        <span className="absolute top-2 right-2 text-xs bg-black/60 text-white px-2 py-0.5 rounded-full">
                          {activeImageIdx + 1} / {postImages.length}
                        </span>
                        <div className="absolute bottom-3 left-1/2 -translate-x-1/2 flex gap-1.5">
                          {postImages.map((_, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => setActiveImageIdx(i)}
                              className={cn(
                                "h-1.5 rounded-full transition-all",
                                i === activeImageIdx ? "w-4 bg-white" : "w-1.5 bg-white/50 hover:bg-white/80"
                              )}
                            />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                )
              ) : post.creative_url ? (
                /* Legacy single image — not yet in post_images */
                <MediaThumb url={post.creative_url} box="rounded-lg" className="w-full rounded-lg object-contain max-h-[500px]" />
              ) : isSSRole ? (
                <label className="block cursor-pointer">
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*,video/*"
                    multiple
                    disabled={uploadingImage}
                    onChange={(e) => {
                      if (e.target.files?.length) uploadImages(e.target.files);
                      e.target.value = "";
                    }}
                  />
                  <div className={cn(
                    "aspect-video rounded-lg border-2 border-dashed flex flex-col items-center justify-center gap-2 transition-colors",
                    isDragOver ? "border-primary bg-primary/5" : "border-border/40 hover:border-primary/40 hover:bg-muted/30"
                  )}>
                    <Upload className="h-8 w-8 text-muted-foreground/40" />
                    <p className="text-sm text-muted-foreground/60">Drag & drop or click to upload</p>
                    <p className="text-xs text-muted-foreground/40">Images or videos, multiple supported</p>
                  </div>
                </label>
              ) : (
                <div className="aspect-video bg-muted rounded-lg flex items-center justify-center">
                  <ImageIcon className="h-12 w-12 text-muted-foreground/30" />
                </div>
              )}
            </CardContent>
          </Card>

          {/* Caption & Hashtags / Design */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">
                {effectiveTab === "design_notes" ? "Design Brief" : effectiveTab === "notes" ? "Prompts" : "Caption"}
              </CardTitle>
              {isSSRole && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => navigate(`/client/generate?post_id=${postId}`)}
                >
                  <Sparkles className="h-3 w-3 mr-1" />
                  Generate with AI
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {allTabs.length > 0 ? (
                <div className="space-y-3">
                  {/* Platform tab pills */}
                  <div className="flex flex-wrap gap-1.5">
                    {allTabs.map(tabKey => (
                      <button
                        key={tabKey}
                        type="button"
                        onClick={() => { setActivePlatformTab(tabKey); setEditingCaption(false); }}
                        className={cn(
                          "px-2.5 py-1 rounded-md text-xs font-medium transition-colors",
                          effectiveTab === tabKey
                            ? "bg-primary text-primary-foreground"
                            : "bg-muted text-muted-foreground hover:bg-muted/70"
                        )}
                      >
                        {tabKey === "notes" ? "Prompts" : (PLATFORM_LABELS[tabKey] ?? tabKey)}
                      </button>
                    ))}
                  </div>
                  {/* Tab content — extract active tab data once */}
                  {(() => {
                    const tabData = platformContent?.[effectiveTab] ?? {};

                    // Notes tab
                    if (effectiveTab === "notes") {
                      const designPromptsStr = hasRenderableValue(postDesignPrompts)
                        ? (typeof postDesignPrompts === "string"
                            ? postDesignPrompts
                            : JSON.stringify(postDesignPrompts, null, 2))
                        : null;
                      return (
                        <div className="space-y-5 text-sm">
                          <div>
                            <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">Notes</p>
                            <p className="text-foreground whitespace-pre-wrap leading-relaxed">
                              {postNotes?.trim() || <span className="text-muted-foreground italic">No notes added.</span>}
                            </p>
                          </div>
                          {isSSRole && (
                            <>
                              <Separator />
                              <div>
                                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">Design Notes</p>
                                <p className="text-foreground whitespace-pre-wrap leading-relaxed">
                                  {postDesignNotes?.trim() || <span className="text-muted-foreground italic">No design notes.</span>}
                                </p>
                              </div>
                              <Separator />
                              <div>
                                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">Design Prompts</p>
                                {designPromptsStr ? (
                                  <pre className="rounded-md bg-muted/60 border border-border p-3 text-xs font-mono text-foreground overflow-x-auto whitespace-pre-wrap break-words leading-relaxed max-h-[400px] overflow-y-auto">
                                    {designPromptsStr}
                                  </pre>
                                ) : (
                                  <p className="text-muted-foreground italic">No design prompts.</p>
                                )}
                              </div>
                            </>
                          )}
                        </div>
                      );
                    }

                    // Design brief tab (Canvas output)
                    if (effectiveTab === "design_notes") {
                      const dn = tabData as {
                        analysis?: string;
                        json_prompt?: Record<string, unknown>;
                        tweaks?: string[];
                        canva_brief?: string;
                      };
                      const hasContent = dn.analysis || dn.json_prompt || (dn.tweaks && dn.tweaks.length > 0);
                      if (!hasContent) {
                        return (
                          <p className="text-sm text-muted-foreground italic py-2">
                            No design brief yet. Canvas will generate one when this post is ready for design.
                          </p>
                        );
                      }
                      const jsonString = dn.json_prompt
                        ? JSON.stringify(dn.json_prompt, null, 2)
                        : null;
                      return (
                        <div className="space-y-5">
                          {dn.analysis && (
                            <div>
                              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">Analysis</p>
                              <p className="text-sm text-foreground leading-relaxed">{dn.analysis}</p>
                            </div>
                          )}
                          {jsonString && (
                            <div>
                              <div className="flex items-center justify-between mb-1.5">
                                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide">JSON Prompt</p>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  className="h-6 px-2 text-xs gap-1"
                                  onClick={() => {
                                    navigator.clipboard.writeText(jsonString);
                                    setCopiedJsonPrompt(true);
                                    setTimeout(() => setCopiedJsonPrompt(false), 2000);
                                  }}
                                >
                                  {copiedJsonPrompt ? (
                                    <><Check className="h-3 w-3" /> Copied</>
                                  ) : (
                                    <><Copy className="h-3 w-3" /> Copy</>
                                  )}
                                </Button>
                              </div>
                              <pre className="rounded-md bg-muted/60 border border-border p-3 text-xs font-mono text-foreground overflow-x-auto whitespace-pre-wrap break-words leading-relaxed max-h-[400px] overflow-y-auto">
                                {jsonString}
                              </pre>
                            </div>
                          )}
                          {dn.tweaks && dn.tweaks.length > 0 && (
                            <div>
                              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">Tweaks</p>
                              <ul className="space-y-1">
                                {dn.tweaks.map((tweak, i) => (
                                  <li key={i} className="text-sm text-foreground flex items-start gap-2">
                                    <span className="mt-1.5 h-1.5 w-1.5 rounded-full bg-muted-foreground/60 shrink-0" />
                                    {tweak}
                                  </li>
                                ))}
                              </ul>
                            </div>
                          )}
                          {dn.canva_brief && (
                            <div>
                              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wide mb-1.5">Canva Brief</p>
                              <p className="text-sm text-foreground leading-relaxed whitespace-pre-wrap bg-muted/40 rounded-md p-3 border border-border">
                                {dn.canva_brief}
                              </p>
                            </div>
                          )}
                        </div>
                      );
                    }

                    if (effectiveTab === "email") {
                      return (
                        <div className="space-y-3">
                          {tabData.subject && (
                            <div>
                              <p className="text-xs text-muted-foreground font-medium mb-1">Subject</p>
                              <p className="text-sm text-foreground">{tabData.subject}</p>
                            </div>
                          )}
                          {tabData.preview_text && (
                            <div>
                              <p className="text-xs text-muted-foreground font-medium mb-1">Preview Text</p>
                              <p className="text-sm text-foreground">{tabData.preview_text}</p>
                            </div>
                          )}
                          {tabData.body && (
                            <>
                              <Separator />
                              <p className="text-xs text-muted-foreground font-medium mb-1">Body</p>
                              <p className="text-sm text-foreground whitespace-pre-wrap">{tabData.body}</p>
                            </>
                          )}
                          {!tabData.subject && !tabData.body && (
                            <p className="text-sm text-muted-foreground">No email content yet</p>
                          )}
                        </div>
                      );
                    }
                    // Editable caption for non-email platforms
                    const captionValue = tabData.caption || "";
                    return (
                      <div className="space-y-2">
                        {editingCaption ? (
                          <div className="space-y-2">
                            <Textarea
                              ref={captionTextareaRef}
                              value={captionDraft}
                              onChange={(e) => setCaptionDraft(e.target.value)}
                              className="min-h-[120px] text-sm resize-none focus-visible:ring-primary"
                              autoFocus
                            />
                            <div className="flex items-center gap-2">
                              <Button
                                size="sm"
                                disabled={savingCaption}
                                onClick={() => savePlatformCaption(effectiveTab, captionDraft)}
                              >
                                <Save className="h-3 w-3 mr-1" />
                                {savingCaption ? "Saving..." : "Save"}
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                disabled={savingCaption}
                                onClick={() => setEditingCaption(false)}
                              >
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div
                            role="button"
                            tabIndex={0}
                            className="group relative cursor-pointer rounded-md px-2 py-1.5 -mx-2 hover:bg-muted/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                            onClick={() => {
                              setCaptionDraft(captionValue);
                              setEditingCaption(true);
                              setTimeout(() => captionTextareaRef.current?.focus(), 0);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setCaptionDraft(captionValue);
                                setEditingCaption(true);
                                setTimeout(() => captionTextareaRef.current?.focus(), 0);
                              }
                            }}
                            title="Click to edit caption"
                            aria-label="Edit caption"
                          >
                            <p className="text-sm text-foreground whitespace-pre-wrap">
                              {captionValue || <span className="text-muted-foreground italic">No caption yet — click to add</span>}
                            </p>
                            <Pencil className="absolute top-2 right-2 h-3.5 w-3.5 text-muted-foreground opacity-0 group-hover:opacity-100 transition-opacity" />
                          </div>
                        )}
                        {tabData.hashtags && !editingCaption && (
                          <>
                            <Separator className="my-3" />
                            <div className="flex items-center gap-1 text-sm text-muted-foreground">
                              <Hash className="h-3 w-3" />
                              {tabData.hashtags}
                            </div>
                          </>
                        )}
                      </div>
                    );
                  })()}
                </div>
              ) : (
                /* Fallback: no platform_content */
                <>
                  <p className="text-sm text-foreground whitespace-pre-wrap">{post.caption || "No caption yet"}</p>
                  {post.hashtags && (
                    <>
                      <Separator className="my-3" />
                      <div className="flex items-center gap-1 text-sm text-muted-foreground">
                        <Hash className="h-3 w-3" />
                        {post.hashtags}
                      </div>
                    </>
                  )}
                </>
              )}
            </CardContent>
          </Card>

          {/* Version History */}
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="text-base">Version History</CardTitle>
              {isSSRole && (
                <label className="cursor-pointer">
                  <input
                    type="file"
                    className="hidden"
                    accept="image/*,video/*"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) uploadNewVersion(file);
                    }}
                    disabled={uploadingVersion}
                  />
                  <Button variant="outline" size="sm" asChild>
                    <span>
                      <Upload className="h-3 w-3 mr-1" />
                      {uploadingVersion ? "Uploading..." : "New Version"}
                    </span>
                  </Button>
                </label>
              )}
            </CardHeader>
            <CardContent>
              {versions.length === 0 ? (
                <p className="text-sm text-muted-foreground">No versions yet</p>
              ) : (
                <div className="space-y-3">
                  {versions.map((v: any) => (
                    <div key={v.id} className="flex items-start gap-3 p-2 rounded-md hover:bg-muted/50 cursor-pointer" onClick={() => setLightboxVersion(v)}>
                      <div className="relative h-12 w-12 rounded bg-muted flex items-center justify-center shrink-0 overflow-hidden">
                        {v.creative_url ? (
                          <MediaThumb url={v.creative_url} small className="h-12 w-12 object-cover" />
                        ) : (
                          <ImageIcon className="h-4 w-4 text-muted-foreground/40" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium">Version {v.version_number}</p>
                        <p className="text-xs text-muted-foreground">
                          {v.users?.name || "Team"} · {new Date(v.created_at).toLocaleDateString()}
                        </p>
                        {v.caption && (
                          <p className="text-xs text-muted-foreground mt-1 line-clamp-2">{v.caption}</p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Comments */}
          <Card>
            <CardHeader>
              <CardTitle className="text-base flex items-center gap-2">
                <MessageSquare className="h-4 w-4" />
                Comments ({comments.filter((c: any) => isSSRole || !c.is_internal).length})
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              {comments.filter((c: any) => isSSRole || !c.is_internal).length === 0 && (
                <p className="text-sm text-muted-foreground">No comments yet</p>
              )}
              {comments
                .filter((c: any) => isSSRole || !c.is_internal)
                .map((c: any) => (
                  <div
                    key={c.id}
                    className={cn(
                      "flex gap-3 rounded-lg p-2 -mx-2",
                      c.is_internal && "bg-amber-50 border border-amber-200"
                    )}
                  >
                    <div className="h-8 w-8 rounded-full bg-primary/10 flex items-center justify-center text-xs font-medium text-primary shrink-0">
                      {(c.users?.name || c.users?.email || "?")[0].toUpperCase()}
                    </div>
                    <div className="flex-1">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <span className="text-sm font-medium">{c.users?.name || c.users?.email}</span>
                        {c.is_internal && (
                          <span className="inline-flex items-center gap-1 text-xs text-amber-700 font-medium">
                            <Lock className="h-3 w-3" /> Internal
                          </span>
                        )}
                        {c.source === "email" && (
                          <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                            <Mail className="h-3 w-3" /> via email
                          </span>
                        )}
                        {c.mentions?.length > 0 && (
                          <span className="text-xs text-primary font-medium">
                            → {c.mentions.map((id: string) => {
                              const u = taggable.find((u: any) => u.id === id);
                              return u?.name || u?.email || id;
                            }).join(", ")}
                          </span>
                        )}
                        <span className="text-xs text-muted-foreground">{new Date(c.created_at).toLocaleString()}</span>
                      </div>
                      <p className="text-sm text-foreground mt-1">{c.body}</p>
                    </div>
                  </div>
                ))}
              <Separator />
              {/* Comment composer */}
              <div className="space-y-2">
                {isSSRole && (
                  <div className="flex items-center gap-3">
                    {/* Internal / Comment toggle */}
                    <div className="flex rounded-md border overflow-hidden text-xs">
                      <button
                        type="button"
                        onClick={() => setCommentIsInternal(false)}
                        className={cn(
                          "px-3 py-1.5 font-medium transition-colors",
                          !commentIsInternal ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted"
                        )}
                      >
                        Comment
                      </button>
                      <button
                        type="button"
                        onClick={() => setCommentIsInternal(true)}
                        className={cn(
                          "px-3 py-1.5 font-medium transition-colors flex items-center gap-1",
                          commentIsInternal ? "bg-amber-500 text-white" : "bg-background text-muted-foreground hover:bg-muted"
                        )}
                      >
                        <Lock className="h-3 w-3" /> Internal
                      </button>
                    </div>
                    {/* Tag someone */}
                    <Popover>
                      <PopoverTrigger asChild>
                        <Button variant="outline" size="sm" className="h-7 text-xs gap-1">
                          <Tag className="h-3 w-3" />
                          {commentMentions.length > 0
                            ? commentMentions.map((id) => {
                                const u = taggable.find((u: any) => u.id === id);
                                return u?.name || u?.email || "?";
                              }).join(", ")
                            : "Tag someone"}
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-52 p-1" align="start">
                        {/* Agents first, then humans */}
                        {[
                          ...ssUsers.filter((u: any) => u?.isAgent),
                          ...ssUsers.filter((u: any) => !u?.isAgent),
                          ...clientUsers,
                        ].filter((u: any) => u?.id && u.id !== profile?.id).map((u: any) => (
                          <button
                            key={u.id}
                            type="button"
                            onClick={() =>
                              setCommentMentions((prev) =>
                                prev.includes(u.id) ? prev.filter((id) => id !== u.id) : [...prev, u.id]
                              )
                            }
                            className={cn(
                              "w-full text-left px-2 py-1.5 rounded text-sm hover:bg-muted flex items-center gap-2",
                              commentMentions.includes(u.id) && "font-medium text-primary"
                            )}
                          >
                            <span className={cn(
                              "h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0",
                              u.isAgent ? "bg-violet-100 text-violet-700" : u.isClient ? "bg-coral/15 text-coral" : "bg-primary/10 text-primary"
                            )}>
                              {u.isAgent ? "⚡" : (u.name || u.email || "?")[0].toUpperCase()}
                            </span>
                            <span className="flex-1">{u.name || u.email}</span>
                            {u.isAgent && <span className="text-[10px] text-violet-500 font-medium">AI</span>}
                            {u.isClient && <span className="text-[10px] text-coral font-medium">Client</span>}
                            {commentMentions.includes(u.id) && <Check className="h-3.5 w-3.5 ml-auto" />}
                          </button>
                        ))}
                      </PopoverContent>
                    </Popover>
                  </div>
                )}
                <div className="flex gap-2">
                  <Textarea
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder={commentIsInternal ? "Internal note (team only)..." : "Write a comment..."}
                    className={cn("min-h-[60px]", commentIsInternal && "border-amber-300 bg-amber-50/50")}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) addComment.mutate();
                    }}
                  />
                  <Button
                    onClick={() => addComment.mutate()}
                    disabled={!commentText.trim() || addComment.isPending}
                    size="sm"
                    className="self-end"
                  >
                    Send
                  </Button>
                </div>
              </div>
            </CardContent>
          </Card>
        </div>

        {/* Sidebar */}
        <div className="space-y-6">
          {/* Details */}
          <Card>
            <CardHeader><CardTitle className="text-base">Details</CardTitle></CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="flex items-center gap-2">
                <Calendar className="h-4 w-4 text-muted-foreground" />
                {isSSRole ? (
                  <label className="flex items-center gap-2 flex-1">
                    <span className="text-muted-foreground text-xs">Scheduled</span>
                    <input
                      type="datetime-local"
                      className="flex-1 rounded-md border border-input bg-background px-2 py-1 text-xs"
                      value={post.scheduled_at ? new Date(new Date(post.scheduled_at).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : ""}
                      onChange={async (e) => {
                        const v = e.target.value ? new Date(e.target.value).toISOString() : null;
                        const { error } = await supabase.from("posts").update({ scheduled_at: v } as any).eq("id", postId!);
                        if (error) toast.error("Could not save the date");
                        else { queryClient.invalidateQueries({ queryKey: ["post-detail", postId] }); toast.success(v ? "Scheduled date saved" : "Date cleared"); }
                      }}
                    />
                  </label>
                ) : (
                  <span>{post.scheduled_at ? new Date(post.scheduled_at).toLocaleDateString() : "Not scheduled"}</span>
                )}
              </div>
              {(post as any).posted_at && (
                <div className="flex items-center gap-2">
                  <Calendar className="h-4 w-4 text-primary" />
                  <span>Posted {new Date((post as any).posted_at).toLocaleDateString()}</span>
                </div>
              )}
              {post.created_at && (() => {
                const days = Math.max(0, Math.floor((Date.now() - new Date(post.created_at).getTime()) / 86400000));
                return (
                  <div className="flex items-center gap-2">
                    <Calendar className="h-4 w-4 text-muted-foreground" />
                    <span>Created {new Date(post.created_at).toLocaleDateString()}</span>
                    <span className="text-xs text-muted-foreground">{days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`}</span>
                  </div>
                );
              })()}
              <div>
                <Label className="text-muted-foreground text-xs">Status</Label>
                <Badge variant="secondary" className="mt-1">{post.status_column.replace(/_/g, " ")}</Badge>
              </div>
              {isSSRole && (post as any).assigned_to_user_id && (
                <div>
                  <Label className="text-muted-foreground text-xs">Assigned to</Label>
                  <p className="mt-1">{(post as any).assigned_to_user_id}</p>
                </div>
              )}
              {isSSRole && (post as any).reviewer_user_id && (
                <div>
                  <Label className="text-muted-foreground text-xs">Reviewer</Label>
                  <p className="mt-1">{(post as any).reviewer_user_id}</p>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Design Complete Panel */}
          {isSSRole && post.status_column === "design" && (
            <Card className="border-primary">
              <CardHeader><CardTitle className="text-base">Design Review</CardTitle></CardHeader>
              <CardContent>
                <Button
                  className="w-full"
                  onClick={() => setDesignCompleteDialog(true)}
                >
                  <Check className="h-4 w-4 mr-2" />
                  Design Complete — Send for Review
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Approval Panel */}
          {canApprove && isApprovalStatus && (
            <Card className="border-primary">
              <CardHeader><CardTitle className="text-base">Approval</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <Button
                  className="w-full"
                  onClick={() => setApprovalDialog("approve")}
                >
                  <Check className="h-4 w-4 mr-2" />
                  Approve
                </Button>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setApprovalDialog("approve_with_notes")}
                >
                  <FileEdit className="h-4 w-4 mr-2" />
                  Approve with Notes
                </Button>
                <Button
                  variant="secondary"
                  className="w-full"
                  onClick={() => setApprovalDialog("request_changes")}
                >
                  <AlertTriangle className="h-4 w-4 mr-2" />
                  Request Changes
                </Button>
              </CardContent>
            </Card>
          )}

          {/* Approval History */}
          {approvals.length > 0 && (
            <Card>
              <CardHeader><CardTitle className="text-base">Approval History</CardTitle></CardHeader>
              <CardContent className="space-y-3">
                {approvals.map((a: any) => (
                  <div key={a.id} className="text-sm">
                    <div className="flex items-center gap-2">
                      <Badge
                        variant="outline"
                        className={
                          a.type === "approve"
                            ? "border-green-500 text-green-700"
                            : a.type === "approve_with_notes"
                            ? "border-blue-500 text-blue-700"
                            : "border-orange-500 text-orange-700"
                        }
                      >
                        {a.type === "approve" ? "Approved" : a.type === "approve_with_notes" ? "Approved w/ Notes" : "Changes Requested"}
                      </Badge>
                    </div>
                    <p className="text-xs text-muted-foreground mt-1">
                      {a.users?.name || a.users?.email} · {new Date(a.created_at).toLocaleDateString()}
                    </p>
                    {a.note && <p className="text-xs mt-1 text-foreground">{a.note}</p>}
                  </div>
                ))}
              </CardContent>
            </Card>
          )}

          {/* Internal Notes (SS only) */}
          {isSSRole && (
            <Card className="border-dashed">
              <CardHeader><CardTitle className="text-base">Internal Notes</CardTitle></CardHeader>
              <CardContent className="space-y-2">
                <Textarea
                  value={internalNotes ?? (post as any).internal_notes ?? ""}
                  onChange={(e) => setInternalNotes(e.target.value)}
                  placeholder="Team-only notes..."
                  className="min-h-[80px]"
                />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => saveNotes.mutate()}
                  disabled={saveNotes.isPending}
                >
                  <Save className="h-3 w-3 mr-1" />
                  Save Notes
                </Button>
              </CardContent>
            </Card>
          )}
        </div>
      </div>

      <ImageLightbox
        open={!!lightboxVersion}
        onOpenChange={(o) => { if (!o) setLightboxVersion(null); }}
        imageUrl={lightboxVersion?.creative_url ?? null}
        title={lightboxVersion ? `Version ${lightboxVersion.version_number}` : undefined}
      >
        <div className="text-sm space-y-1">
          <p className="text-white/60">
            Uploaded by {lightboxVersion?.users?.name || "Team"} · {lightboxVersion && new Date(lightboxVersion.created_at).toLocaleString()}
          </p>
          {lightboxVersion?.caption && <p className="text-white/90">{lightboxVersion.caption}</p>}
          {lightboxVersion?.hashtags && <p className="text-white/60">#{lightboxVersion.hashtags}</p>}
        </div>
      </ImageLightbox>

      {/* Post Image Lightbox */}
      <ImageLightbox
        open={lightboxIndex !== null}
        onOpenChange={(o) => { if (!o) setLightboxIndex(null); }}
        items={postImages.map((img) => ({ url: img.url, alt: img.alt_text }))}
        startIndex={lightboxIndex ?? 0}
        onIndexChange={setActiveImageIdx}
      />

      {/* Delete Image Confirmation Dialog */}
      <Dialog open={!!deleteImageDialog} onOpenChange={(o) => { if (!o) setDeleteImageDialog(null); }}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove Image</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Remove this image? This cannot be undone.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteImageDialog(null)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={!!deletingImageId}
              onClick={async () => {
                if (deleteImageDialog) {
                  const success = await deleteImage(deleteImageDialog);
                  if (success) setDeleteImageDialog(null);
                }
              }}
            >
              {deletingImageId ? "Removing..." : "Remove"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Design Complete Confirmation Dialog */}
      <Dialog open={designCompleteDialog} onOpenChange={setDesignCompleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Send to Corey for Review</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Send to Corey for review?
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDesignCompleteDialog(false)}>
              Cancel
            </Button>
            <Button
              onClick={() => markDesignComplete.mutate()}
              disabled={markDesignComplete.isPending}
            >
              {markDesignComplete.isPending ? "Sending..." : "Confirm"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Delete Post Confirmation Dialog */}
      <Dialog open={deleteDialog} onOpenChange={setDeleteDialog}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Post</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Are you sure you want to delete this post? This cannot be undone.
          </p>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setDeleteDialog(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => deletePost.mutate()}
              disabled={deletePost.isPending}
            >
              {deletePost.isPending ? "Deleting..." : "Delete Post"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Approval Confirmation Dialog */}
      <Dialog open={!!approvalDialog} onOpenChange={() => setApprovalDialog(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {approvalDialog === "approve"
                ? "Approve Post"
                : approvalDialog === "approve_with_notes"
                ? "Approve with Notes"
                : "Request Changes"}
            </DialogTitle>
          </DialogHeader>
          {approvalDialog !== "approve" && (
            <div className="space-y-2">
              <Label>{approvalDialog === "request_changes" ? "What changes are needed?" : "Notes"}</Label>
              <Textarea
                value={approvalNote}
                onChange={(e) => setApprovalNote(e.target.value)}
                placeholder={
                  approvalDialog === "request_changes"
                    ? "Describe the changes you'd like..."
                    : "Add your notes..."
                }
              />
            </div>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setApprovalDialog(null)}>
              Cancel
            </Button>
            <Button
              onClick={() => submitApproval.mutate()}
              disabled={
                submitApproval.isPending ||
                (approvalDialog !== "approve" && !approvalNote.trim())
              }
            >
              Confirm
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit dialog — reuses WorkflowCardDialog for full edit capabilities */}
      {editDialogOpen && (
        <WorkflowCardDialog
          post={post}
          open={editDialogOpen}
          onOpenChange={(open) => {
            setEditDialogOpen(open);
            if (!open) {
              // Refresh post data after dialog closes in case edits were saved
              queryClient.invalidateQueries({ queryKey: ["post-detail", postId] });
            }
          }}
          ssUsers={ssUsers}
        />
      )}
    </div>
  );
}
