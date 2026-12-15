
import { useState, useRef, useCallback, useMemo } from "react";
import { PostThumb } from "@/components/MediaThumb";
import { SSAdminDashboard } from "@/components/dashboard/SSAdminDashboard";
import DesignerDashboard from "@/components/dashboard/DesignerDashboard";
import { useAuth } from "@/contexts/AuthContext";
import SuccessCenter from "./client/SuccessCenter";
import { useClientFilter } from "@/contexts/ClientFilterContext";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { ActivityTimeline } from "@/components/activity/ActivityTimeline";
import { Activity } from "lucide-react";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useNavigate } from "react-router-dom";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { format, isPast } from "date-fns";
import { getWaveEmoji } from "@/lib/waveEmoji";
import {
  CheckSquare,
  MessageSquarePlus,
  FileEdit,
  Calendar,
  Clock,
  AlertTriangle,
  ClipboardList,
  Sparkles,
  CheckCircle2,
  UserPlus,
  Mic,
  Paperclip,
  Send,
  Square,
  X,
  Loader2,
} from "lucide-react";
import { StatCard } from "@/components/ui/stat-card";
import { SectionHeader } from "@/components/ui/section-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { compressImage } from "@/lib/imageUtils";

function useGreeting(userId?: string): string {
  return useMemo(() => {
    if (!userId) return "Hey";
    const key = `last_dashboard_visit_${userId}`;
    const last = localStorage.getItem(key);
    const now = Date.now();
    if (last && now - parseInt(last, 10) < 24 * 60 * 60 * 1000) {
      return "Welcome back";
    }
    localStorage.setItem(key, String(now));
    return "Hey";
  }, [userId]);
}

const TASK_STATUSES = ["backlog", "todo", "in_progress", "waiting", "review", "complete"] as const;
const TASK_STATUS_LABELS: Record<string, string> = {
  backlog: "Backlog", todo: "To Do", in_progress: "In Progress",
  waiting: "Waiting", review: "Review", complete: "Complete",
};

const POST_STATUS_COLORS: Record<string, string> = {
  idea:              "bg-slate-500/10 text-slate-600",
  ai_draft:          "bg-violet-500/10 text-violet-600",
  writing:           "bg-blue-500/10 text-blue-600",
  design:            "bg-fuchsia-500/10 text-fuchsia-600",
  in_progress:       "bg-blue-500/10 text-blue-600",
  corey_review:      "bg-amber-500/10 text-amber-600",
  internal_review:   "bg-amber-500/10 text-amber-600",
  client_approval:   "bg-orange-500/10 text-orange-600",
  request_changes:   "bg-red-500/10 text-red-600",
  ready_to_schedule: "bg-emerald-500/10 text-emerald-600",
  ready_to_send:     "bg-emerald-500/10 text-emerald-600",
  scheduled:         "bg-green-500/10 text-green-600",
  published:         "bg-green-500/10 text-green-600",
  sent:              "bg-green-500/10 text-green-600",
};

function getPostThumbnail(post: any): string | null {
  if (post.post_images?.length) {
    return [...post.post_images].sort((a: any, b: any) => a.position - b.position)[0].url;
  }
  return post.creative_url || null;
}

// ─── Work Queue Dashboard (Admin + Team) ─────────────────────────────────────

function WorkQueueDashboard() {
  const { profile, isSSAdmin } = useAuth();
  const { selectedClientId: globalClientId } = useClientFilter();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<"my" | "team" | "all">("my");
  const greeting = useGreeting(profile?.id);

  const { data: ssUsers = [] } = useQuery({
    queryKey: ["ss-users-list"],
    queryFn: async () => {
      const { data: roles } = await supabase.from("user_roles").select("user_id").in("role", ["ss_admin", "ss_team", "ss_producer", "ss_ops"]);
      if (!roles?.length) return [];
      const ids = [...new Set(roles.map(r => r.user_id))];
      const { data: users } = await supabase.from("users").select("id, name, email").in("id", ids);
      return users || [];
    },
  });

  const { data: myTasks = [] } = useQuery({
    queryKey: ["wq-tasks", profile?.id, filter, globalClientId],
    queryFn: async () => {
      let q = supabase.from("tasks")
        .select("id, title, status, priority, due_at, assigned_to_user_id, assigned_to_team, client_id, project_id, clients(name), projects(name)")
        .not("status", "eq", "complete")
        .order("due_at", { ascending: true, nullsFirst: false })
        .limit(10);
      if (filter === "my") {
        q = q.or(`assigned_to_user_id.eq.${profile!.id},assigned_to_team.eq.true`);
      }
      if (globalClientId) q = q.eq("client_id", globalClientId);
      const { data } = await q;
      return data || [];
    },
    enabled: !!profile,
  });

  const { data: myRequests = [] } = useQuery({
    queryKey: ["wq-requests", profile?.id, filter, globalClientId],
    queryFn: async () => {
      let q = supabase.from("posts")
        .select("id, title, content_type, priority, status_column, created_at, assigned_to_user_id, client_id, created_by_user_id, clients(name), users!posts_created_by_user_id_fkey(name)")
        .eq("source", "client_request")
        .not("status_column", "eq", "published")
        .order("created_at", { ascending: false })
        .limit(10);
      if (filter === "my") {
        q = q.eq("assigned_to_user_id", profile!.id);
      }
      if (globalClientId) q = q.eq("client_id", globalClientId);
      const { data } = await q;
      return (data || []).map((r: any) => ({ ...r, topic: r.title, type: r.content_type, status: r.status_column }));
    },
    enabled: !!profile,
  });

  const { data: approvalsWaiting = [] } = useQuery({
    queryKey: ["wq-approvals"],
    queryFn: async () => {
      const { data } = await supabase.from("posts")
        .select("id, title, content_type, created_at, status_column, client_id, clients(name)")
        .in("status_column", ["internal_review", "client_approval"])
        .order("created_at", { ascending: false })
        .limit(20);
      return data || [];
    },
  });

  const { data: overdueItems = [] } = useQuery({
    queryKey: ["wq-overdue", profile?.id, filter, globalClientId],
    queryFn: async () => {
      const now = new Date().toISOString();
      let tq = supabase.from("tasks")
        .select("id, title, due_at, status, priority, client_id, assigned_to_user_id, clients(name)")
        .lt("due_at", now)
        .not("status", "eq", "complete")
        .order("due_at", { ascending: true })
        .limit(10);
      if (filter === "my") {
        tq = tq.or(`assigned_to_user_id.eq.${profile!.id},assigned_to_team.eq.true`);
      }
      if (globalClientId) tq = tq.eq("client_id", globalClientId);
      let pq = supabase.from("posts")
        .select("id, title, due_at, status_column, client_id, assigned_to_user_id, clients(name)")
        .lt("due_at", now)
        .not("status_column", "eq", "published")
        .order("due_at", { ascending: true })
        .limit(10);
      if (filter === "my") {
        pq = pq.eq("assigned_to_user_id", profile!.id);
      }
      if (globalClientId) pq = pq.eq("client_id", globalClientId);
      const [{ data: tasks }, { data: posts }] = await Promise.all([tq, pq]);
      const items: any[] = [];
      (tasks || []).forEach(t => items.push({ ...t, _type: "task", _status: t.status }));
      (posts || []).forEach(p => items.push({ ...p, _type: "post", _status: p.status_column }));
      items.sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime());
      return items;
    },
    enabled: !!profile,
  });

  const { data: myPosts = [] } = useQuery({
    queryKey: ["wq-my-posts", profile?.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("posts")
        .select("id, title, platform, status_column, due_at, created_at, creative_url, clients(name), post_images(id, url, position)")
        .eq("assigned_to_user_id", profile!.id)
        .not("status_column", "in", '("published","sent","complete")')
        .order("due_at", { ascending: true, nullsFirst: false })
        .order("created_at", { ascending: true })
        .limit(10);
      return data || [];
    },
    enabled: !!profile,
  });

  const taskCount = myTasks.length;
  const requestCount = myRequests.length;
  const approvalCount = approvalsWaiting.length;
  const overdueCount = overdueItems.length;

  const updateTaskStatus = async (taskId: string, status: string) => {
    await supabase.from("tasks").update({ status }).eq("id", taskId);
    queryClient.invalidateQueries({ queryKey: ["wq-tasks"] });
    queryClient.invalidateQueries({ queryKey: ["wq-overdue"] });
  };

  const updateTaskAssignee = async (taskId: string, userId: string) => {
    await supabase.from("tasks").update({ assigned_to_user_id: userId }).eq("id", taskId);
    queryClient.invalidateQueries({ queryKey: ["wq-tasks"] });
  };

  const updateRequestStatus = async (requestId: string, status: string) => {
    await supabase.from("posts").update({ status_column: status as any } as any).eq("id", requestId);
    queryClient.invalidateQueries({ queryKey: ["wq-requests"] });
  };

  return (
    <div className="p-4 sm:p-8 max-w-6xl mx-auto space-y-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold text-foreground tracking-tight">
            {profile?.name ? `${greeting}, ${profile.name.split(" ")[0]} ${getWaveEmoji(profile.name)}` : "Work Queue"}
          </h1>
          <p className="text-muted-foreground mt-1">Here's what needs your attention today.</p>
        </div>
        <Tabs value={filter} onValueChange={(v) => setFilter(v as any)}>
          <TabsList className="bg-muted/50">
            <TabsTrigger value="my" className="text-xs">My Work</TabsTrigger>
            <TabsTrigger value="team" className="text-xs">Team</TabsTrigger>
            {isSSAdmin && <TabsTrigger value="all" className="text-xs">All</TabsTrigger>}
          </TabsList>
        </Tabs>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Tasks" value={taskCount} icon={<ClipboardList className="h-4 w-4" />} onClick={() => navigate("/team/tasks")} />
        <StatCard label="Requests" value={requestCount} icon={<MessageSquarePlus className="h-4 w-4" />} onClick={() => navigate("/requests")} />
        <StatCard label="Approvals" value={approvalCount} icon={<CheckSquare className="h-4 w-4" />} onClick={() => navigate("/approvals")} />
        <StatCard label="Overdue" value={overdueCount} icon={<AlertTriangle className="h-4 w-4" />} accent="destructive" onClick={() => navigate("/team/tasks?filter=overdue")} />
      </div>

      {/* My Posts */}
      <section>
        <SectionHeader title="My Posts" icon={<FileEdit className="h-5 w-5" />} />
        {myPosts.length === 0 ? (
          <EmptyState title="No posts assigned to you right now" compact />
        ) : (
          <div className="card-elevated divide-y divide-border/40">
            {myPosts.map((post: any) => {
              const thumb = getPostThumbnail(post);
              const overdue = post.due_at && isPast(new Date(post.due_at));
              return (
                <div key={post.id} className="flex items-center gap-3 px-4 py-3 hover:bg-muted/30 transition-colors">
                  {thumb ? (
                    <PostThumb post={post} small box="h-9 w-12 rounded-md shrink-0 bg-muted" className="h-full w-full object-cover" />
                  ) : (
                    <div className="h-9 w-12 rounded-md bg-muted shrink-0 flex items-center justify-center">
                      <FileEdit className="h-4 w-4 text-muted-foreground" />
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-foreground truncate">{post.title}</p>
                    {post.clients?.name && (
                      <Badge variant="outline" className="text-[10px] mt-0.5">{post.clients.name}</Badge>
                    )}
                  </div>
                  <Badge className={`text-[10px] border-0 shrink-0 hidden sm:inline-flex capitalize ${POST_STATUS_COLORS[post.status_column] || "bg-muted text-muted-foreground"}`}>
                    {post.status_column.replace(/_/g, " ")}
                  </Badge>
                  {post.due_at && (
                    <span className={`text-[11px] shrink-0 font-medium ${overdue ? "text-destructive" : "text-muted-foreground"}`}>
                      {format(new Date(post.due_at), "MMM d")}
                    </span>
                  )}
                  <Button size="sm" variant="ghost" className="h-7 px-2.5 text-xs shrink-0" onClick={() => navigate(`/approvals/${post.id}`)}>
                    Open
                  </Button>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Tasks */}
      <section>
        <SectionHeader title="Tasks" icon={<ClipboardList className="h-5 w-5" />} action="View all" onAction={() => navigate("/team/tasks")} />
        {myTasks.length === 0 ? (
          <EmptyState title="All clear! No outstanding tasks 🎉" compact />
        ) : (
          <div className="card-elevated divide-y divide-border/40">
            {myTasks.map((task: any) => (
              <div
                key={task.id}
                className="flex items-center justify-between px-4 py-3 hover:bg-muted/30 transition-colors cursor-pointer group"
                onClick={() => navigate("/team/tasks")}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <button
                    className="shrink-0 h-5 w-5 rounded-full border-2 border-muted-foreground/30 hover:border-primary hover:bg-primary/10 transition-colors flex items-center justify-center"
                    onClick={(e) => { e.stopPropagation(); updateTaskStatus(task.id, "complete"); }}
                  >
                    <CheckCircle2 className="h-3 w-3 text-transparent group-hover:text-muted-foreground/30" />
                  </button>
                  <span className="text-sm font-medium text-foreground truncate">{task.title}</span>
                  {task.clients?.name && <Badge variant="outline" className="text-[10px] shrink-0 hidden sm:inline-flex">{task.clients.name}</Badge>}
                </div>
                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  {task.due_at && (
                    <span className={`text-[11px] ${isPast(new Date(task.due_at)) ? "text-destructive font-medium" : "text-muted-foreground"}`}>
                      {format(new Date(task.due_at), "MMM d")}
                    </span>
                  )}
                  <Select value={task.status} onValueChange={(v) => updateTaskStatus(task.id, v)}>
                    <SelectTrigger className="h-7 text-[11px] w-[90px] border-0 bg-muted/50 rounded-lg">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {TASK_STATUSES.map(s => (
                        <SelectItem key={s} value={s} className="text-xs">{TASK_STATUS_LABELS[s]}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={task.assigned_to_user_id || ""} onValueChange={(v) => updateTaskAssignee(task.id, v)}>
                    <SelectTrigger className="h-7 text-xs w-7 border-none bg-transparent p-0 opacity-0 group-hover:opacity-100 transition-opacity" title="Assign">
                      <UserPlus className="h-3.5 w-3.5 text-muted-foreground" />
                    </SelectTrigger>
                    <SelectContent>
                      {ssUsers.map(u => (
                        <SelectItem key={u.id} value={u.id} className="text-xs">{u.name || u.email}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Requests */}
      <section>
        <SectionHeader title="Requests" icon={<MessageSquarePlus className="h-5 w-5" />} action="View all" onAction={() => navigate("/requests")} />
        {myRequests.length === 0 ? (
          <EmptyState title="No assigned requests" compact />
        ) : (
          <div className="card-elevated divide-y divide-border/40">
            {myRequests.map((req: any) => (
              <div
                key={req.id}
                className="flex items-center justify-between px-4 py-3 hover:bg-muted/30 transition-colors cursor-pointer"
                onClick={() => navigate("/requests")}
              >
                <div className="flex items-center gap-3 min-w-0 flex-1">
                  <span className="text-sm font-medium text-foreground truncate">{req.topic}</span>
                  {req.clients?.name && <Badge variant="outline" className="text-[10px] shrink-0 hidden sm:inline-flex">{req.clients.name}</Badge>}
                </div>
                <div className="flex items-center gap-2 shrink-0" onClick={(e) => e.stopPropagation()}>
                  <span className="text-[11px] text-muted-foreground">{format(new Date(req.created_at), "MMM d")}</span>
                  <Select value={req.status} onValueChange={(v) => updateRequestStatus(req.id, v)}>
                    <SelectTrigger className="h-7 text-[11px] w-[90px] border-0 bg-muted/50 rounded-lg">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="idea" className="text-xs">Idea</SelectItem>
                      <SelectItem value="ai_draft" className="text-xs">AI Draft</SelectItem>
                      <SelectItem value="corey_review" className="text-xs">Corey Review</SelectItem>
                      <SelectItem value="client_approval" className="text-xs">Client Approval</SelectItem>
                      <SelectItem value="approved" className="text-xs">Approved</SelectItem>
                      <SelectItem value="ready_to_schedule" className="text-xs">Ready to Schedule</SelectItem>
                      <SelectItem value="scheduled" className="text-xs">Scheduled</SelectItem>
                      <SelectItem value="published" className="text-xs">Published</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

// ─── Client Dashboard ────────────────────────────────────────────────────────

function ClientDashboard() {
  const { profile, isClientAdmin } = useAuth();
  const navigate = useNavigate();
  const clientGreeting = useGreeting(profile?.id);

  const { data: pendingApprovals = 0 } = useQuery({
    queryKey: ["client-pending-approvals", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return 0;
      const { count } = await supabase.from("posts").select("id", { count: "exact", head: true }).eq("status_column", "client_approval").eq("client_id", profile.client_id);
      return count || 0;
    },
    enabled: !!profile?.client_id,
  });

  const { data: openRequests = 0 } = useQuery({
    queryKey: ["client-open-requests", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return 0;
      const { count } = await supabase.from("posts").select("id", { count: "exact", head: true }).eq("source", "client_request").eq("status_column", "idea").eq("client_id", profile.client_id);
      return count || 0;
    },
    enabled: !!profile?.client_id,
  });

  const { data: clientData } = useQuery({
    queryKey: ["client-plan-and-addons", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return null;
      const { data } = await supabase.from("clients").select("name, plans!plan_id(name, includes_json), whats_new_visible_addons, recommended_item_id").eq("id", profile.client_id).single();
      return data;
    },
    enabled: !!profile?.client_id,
  });

  const { data: marketplaceItems = [] } = useQuery({
    queryKey: ["client-marketplace-items"],
    queryFn: async () => {
      const { data } = await supabase.from("marketplace_items").select("*").eq("is_active", true).order("created_at", { ascending: false });
      return data || [];
    },
  });

  const { data: sentCampaigns = 0 } = useQuery({
    queryKey: ["client-sent-campaigns", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return 0;
      const { count } = await supabase.from("posts").select("id", { count: "exact", head: true }).eq("status_column", "sent").eq("client_id", profile.client_id).eq("content_type", "email_campaign");
      return count || 0;
    },
    enabled: !!profile?.client_id,
  });

  const { data: approvalPosts = [] } = useQuery({
    queryKey: ["client-approval-posts", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return [];
      const { data } = await supabase
        .from("posts")
        .select("id, title, platform, creative_url, post_images(id, url, position)")
        .eq("client_id", profile.client_id)
        .eq("status_column", "client_approval")
        .order("created_at", { ascending: false })
        .limit(20);
      return data || [];
    },
    enabled: !!profile?.client_id,
  });

  const { data: scheduledPosts = [] } = useQuery({
    queryKey: ["client-scheduled-posts", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return [];
      const { data } = await supabase.from("posts").select("id, title, platform, scheduled_at").eq("client_id", profile.client_id).gt("scheduled_at", new Date().toISOString()).order("scheduled_at", { ascending: true }).limit(5);
      return data || [];
    },
    enabled: !!profile?.client_id,
  });

  const recommendedItem = (clientData as any)?.recommended_item_id
    ? marketplaceItems.find((i: any) => i.id === (clientData as any).recommended_item_id)
    : marketplaceItems[0] || null;
  const newestItem = marketplaceItems.find((i: any) => i.id !== recommendedItem?.id) || null;

  const queryClient = useQueryClient();
  const [captureInput, setCaptureInput] = useState("");
  const [captureExpanded, setCaptureExpanded] = useState(false);
  const [captureSaving, setCaptureSaving] = useState(false);
  const [captureRecording, setCaptureRecording] = useState(false);
  const [captureTranscribing, setCaptureTranscribing] = useState(false);
  const captureMediaRef = useRef<MediaRecorder | null>(null);
  const captureChunksRef = useRef<Blob[]>([]);
  const captureFileRef = useRef<HTMLInputElement>(null);
  const captureInputRef = useRef<HTMLTextAreaElement>(null);

  const { data: recentCaptures = [] } = useQuery({
    queryKey: ["client-recent-captures", profile?.client_id],
    queryFn: async () => {
      if (!profile?.client_id) return [];
      const { data } = await supabase
        .from("brain_captures" as any)
        .select("*")
        .eq("client_id", profile.client_id)
        .order("created_at", { ascending: false })
        .limit(3);
      return (data || []) as unknown as Array<{ id: string; type: string; content: string; created_at: string }>;
    },
    enabled: !!profile?.client_id,
  });

  const saveCaptureNote = async () => {
    if (!captureInput.trim() || !profile?.client_id) return;
    setCaptureSaving(true);
    const { error } = await supabase.from("brain_captures" as any).insert({
      client_id: profile.client_id,
      created_by_user_id: profile.id,
      type: "note",
      content: captureInput.trim(),
    });
    setCaptureSaving(false);
    if (error) { toast.error("Failed to save"); return; }
    toast.success("Captured!");
    setCaptureInput("");
    setCaptureExpanded(false);
    queryClient.invalidateQueries({ queryKey: ["client-recent-captures"] });
    queryClient.invalidateQueries({ queryKey: ["brain-captures"] });
  };

  const startCaptureRecording = useCallback(async () => {
    if (!profile?.client_id) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream, { mimeType: "audio/webm" });
      captureChunksRef.current = [];
      mr.ondataavailable = (e) => { if (e.data.size > 0) captureChunksRef.current.push(e.data); };
      mr.onstop = async () => {
        stream.getTracks().forEach(t => t.stop());
        const blob = new Blob(captureChunksRef.current, { type: "audio/webm" });
        const path = `captures/${profile.client_id}/${Date.now()}-voice.webm`;
        const { error } = await supabase.storage.from("creative-assets").upload(path, blob);
        if (error) { toast.error("Upload failed"); return; }
        const url = supabase.storage.from("creative-assets").getPublicUrl(path).data.publicUrl;
        setCaptureTranscribing(true);
        let transcript = "";
        try {
          const { data } = await supabase.functions.invoke("transcribe-capture", { body: { audioUrl: url } });
          transcript = data?.transcript || "";
        } catch {}
        setCaptureTranscribing(false);
        const { error: insertErr } = await supabase.from("brain_captures" as any).insert({
          client_id: profile.client_id,
          created_by_user_id: profile.id,
          type: "voice",
          content: transcript || "Voice note",
          attachment_url: url,
          attachment_name: "voice.webm",
          voice_transcript: transcript,
        });
        if (!insertErr) {
          toast.success("Voice captured!");
          queryClient.invalidateQueries({ queryKey: ["client-recent-captures"] });
        }
      };
      captureMediaRef.current = mr;
      mr.start();
      setCaptureRecording(true);
    } catch { toast.error("Microphone access denied"); }
  }, [profile?.client_id, profile?.id, queryClient]);

  const stopCaptureRecording = useCallback(() => {
    captureMediaRef.current?.stop();
    setCaptureRecording(false);
  }, []);

  const handleCaptureFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files?.length || !profile?.client_id) return;
    setCaptureSaving(true);
    for (const file of Array.from(files)) {
      if (file.size > 10 * 1024 * 1024) { toast.error(`${file.name} too large`); continue; }
      let uploadFile: File | Blob = file;
      if (file.type.startsWith("image/")) uploadFile = await compressImage(file);
      const path = `captures/${profile.client_id}/${Date.now()}-${file.name}`;
      const { error } = await supabase.storage.from("creative-assets").upload(path, uploadFile);
      if (error) continue;
      const url = supabase.storage.from("creative-assets").getPublicUrl(path).data.publicUrl;
      await supabase.from("brain_captures" as any).insert({
        client_id: profile.client_id, created_by_user_id: profile.id,
        type: "file", content: file.name, attachment_url: url, attachment_name: file.name,
      });
    }
    setCaptureSaving(false);
    toast.success("File captured!");
    queryClient.invalidateQueries({ queryKey: ["client-recent-captures"] });
    if (captureFileRef.current) captureFileRef.current.value = "";
  };

  const TYPE_EMOJI: Record<string, string> = { note: "📝", voice: "🎤", link: "🔗", file: "📄" };

  if (!profile?.client_id) {
    return (
      <div className="p-4 sm:p-8 max-w-md mx-auto flex flex-col items-center justify-center text-center py-24 space-y-4">
        <div className="h-14 w-14 rounded-2xl bg-primary/10 flex items-center justify-center">
          <Sparkles className="h-7 w-7 text-primary" />
        </div>
        <h2 className="text-lg font-semibold text-foreground">We're setting up your account</h2>
        <p className="text-sm text-muted-foreground max-w-xs">
          Your workspace is being prepared by our team. You'll have full access shortly.
        </p>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-8 max-w-5xl mx-auto space-y-8">
      {/* Hero greeting */}
      <div>
        <h1 className="text-3xl font-bold text-foreground tracking-tight">
          {clientGreeting}{profile?.name ? `, ${profile.name.split(" ")[0]}` : ""} {getWaveEmoji(profile?.name)}
        </h1>
        <p className="text-muted-foreground mt-1">Here's what's happening with your marketing.</p>
      </div>

      {/* Capture Widget */}
      <div className="card-elevated p-5 space-y-3">
        <p className="text-sm font-semibold text-foreground">💡 What's on your mind?</p>
        {!captureExpanded ? (
          <button
            onClick={() => { setCaptureExpanded(true); setTimeout(() => captureInputRef.current?.focus(), 100); }}
            className="w-full text-left text-sm text-muted-foreground bg-muted/40 rounded-xl px-4 py-3.5 hover:bg-muted/60 transition-colors"
          >
            Tap to capture an idea, link, or thought...
          </button>
        ) : (
          <div className="space-y-2 animate-in slide-in-from-top-2 duration-200">
            <Textarea
              ref={captureInputRef}
              value={captureInput}
              onChange={(e) => setCaptureInput(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); saveCaptureNote(); } }}
              placeholder="What's on your mind?"
              className="min-h-[80px] text-sm resize-none"
              rows={3}
            />
            <div className="flex items-center justify-between">
              <div className="flex gap-1">
                <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={captureRecording ? stopCaptureRecording : startCaptureRecording}>
                  {captureRecording ? <Square className="h-4 w-4 text-destructive" /> : <Mic className="h-4 w-4 text-muted-foreground" />}
                </Button>
                <Button size="icon" variant="ghost" className="h-9 w-9 rounded-full" onClick={() => captureFileRef.current?.click()}>
                  <Paperclip className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
              <div className="flex gap-1.5">
                <Button size="sm" variant="ghost" className="rounded-full" onClick={() => { setCaptureExpanded(false); setCaptureInput(""); }}>
                  Cancel
                </Button>
                <Button size="sm" className="rounded-full gap-1.5" onClick={saveCaptureNote} disabled={!captureInput.trim() || captureSaving}>
                  {captureSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><Send className="h-3.5 w-3.5" /> Capture</>}
                </Button>
              </div>
            </div>
          </div>
        )}
        {captureTranscribing && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="h-3 w-3 animate-spin" /> Transcribing voice...
          </div>
        )}
        {recentCaptures.length > 0 && (
          <div className="space-y-1 pt-1 border-t border-border/30">
            <p className="text-[10px] text-muted-foreground font-semibold uppercase tracking-wider pt-2">Recent</p>
            {recentCaptures.map((c: any) => (
              <div key={c.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-muted/30 text-sm">
                <span className="text-xs">{TYPE_EMOJI[c.type] || "📝"}</span>
                <span className="truncate text-foreground text-xs">{c.content || "Untitled"}</span>
                <span className="ml-auto text-[10px] text-muted-foreground shrink-0">{format(new Date(c.created_at), "MMM d")}</span>
              </div>
            ))}
          </div>
        )}
        <input ref={captureFileRef} type="file" multiple className="hidden" onChange={handleCaptureFile} />
      </div>

      {/* Ready for Review — hidden when empty */}
      {approvalPosts.length > 0 && (
        <section>
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <span className="text-orange-500"><CheckSquare className="h-5 w-5" /></span>
              <div>
                <h3 className="text-base font-semibold text-foreground">Ready for Your Review</h3>
                <p className="text-xs text-muted-foreground">Content waiting for your approval</p>
              </div>
            </div>
            <Badge className="bg-orange-500/10 text-orange-600 border-0 text-xs">{approvalPosts.length} waiting</Badge>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 -mx-1 px-1 snap-x">
            {approvalPosts.map((post: any) => {
              const thumb = getPostThumbnail(post);
              const platforms = post.platform ? post.platform.split(",").map((p: string) => p.trim()).filter(Boolean) : [];
              return (
                <div key={post.id} className="card-elevated flex-shrink-0 w-52 snap-start flex flex-col overflow-hidden">
                  <div className="relative h-28 bg-muted flex items-center justify-center overflow-hidden">
                    {thumb
                      ? <PostThumb post={post} className="w-full h-full object-cover" />
                      : <CheckSquare className="h-8 w-8 text-muted-foreground/30" />
                    }
                  </div>
                  <div className="p-3 flex flex-col gap-2 flex-1">
                    <p className="text-sm font-medium text-foreground line-clamp-2 leading-snug">{post.title}</p>
                    {platforms.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {platforms.slice(0, 2).map((p: string) => (
                          <Badge key={p} variant="secondary" className="text-[10px]">{p}</Badge>
                        ))}
                      </div>
                    )}
                    <Button size="sm" className="mt-auto w-full text-xs h-8" onClick={() => navigate(`/approvals/${post.id}`)}>
                      Review
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Quick Actions — big touch-friendly cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <button
          onClick={() => navigate("/requests?type=social_post")}
          className="card-elevated p-5 text-left hover:shadow-lifted transition-all group"
        >
          <FileEdit className="h-6 w-6 text-primary mb-2 group-hover:scale-110 transition-transform" />
          <p className="font-semibold text-sm text-foreground">Request a Post</p>
          <p className="text-xs text-muted-foreground mt-0.5">Social media content</p>
        </button>
        <button
          onClick={() => navigate("/requests?type=email_campaign")}
          className="card-elevated p-5 text-left hover:shadow-lifted transition-all group"
        >
          <MessageSquarePlus className="h-6 w-6 text-primary mb-2 group-hover:scale-110 transition-transform" />
          <p className="font-semibold text-sm text-foreground">Request an Email</p>
          <p className="text-xs text-muted-foreground mt-0.5">Email campaigns</p>
        </button>
        <button
          onClick={() => navigate("/pipeline")}
          className="card-elevated p-5 text-left hover:shadow-lifted transition-all group"
        >
          <CheckSquare className="h-6 w-6 text-primary mb-2 group-hover:scale-110 transition-transform" />
          <p className="font-semibold text-sm text-foreground">Review Content</p>
          <p className="text-xs text-muted-foreground mt-0.5">{pendingApprovals > 0 ? `${pendingApprovals} awaiting` : "Nothing pending"}</p>
        </button>
      </div>

      {/* Stats */}
      <div className="grid grid-cols-3 gap-3">
        <StatCard label="Awaiting Approval" value={pendingApprovals} icon={<CheckSquare className="h-4 w-4" />} onClick={() => navigate("/pipeline")} />
        <StatCard label="Open Requests" value={openRequests} icon={<MessageSquarePlus className="h-4 w-4" />} onClick={() => navigate("/requests")} />
        <StatCard label="Sent Campaigns" value={sentCampaigns} icon={<CheckCircle2 className="h-4 w-4" />} onClick={() => navigate("/pipeline")} />
      </div>

      {/* Recently Published */}
      <RecentlyPublishedSection clientId={profile?.client_id} />

      {/* Recent Activity */}
      <RecentActivitySection clientId={profile?.client_id} />

      {/* Scheduled Posts */}
      {scheduledPosts.length > 0 && (
        <section>
          <SectionHeader title="Coming Up" icon={<Calendar className="h-5 w-5" />} />
          <div className="card-elevated divide-y divide-border/40">
            {scheduledPosts.map((post: any) => (
              <div key={post.id} className="flex items-center justify-between px-4 py-3 hover:bg-muted/30 cursor-pointer transition-colors" onClick={() => navigate(`/approvals/${post.id}`)}>
                <div className="flex items-center gap-3">
                  <span className="text-xs font-medium text-primary bg-primary/10 px-2 py-0.5 rounded-md min-w-[60px] text-center">{format(new Date(post.scheduled_at), "MMM d")}</span>
                  <span className="text-sm font-medium text-foreground">{post.title}</span>
                </div>
                {post.platform && <Badge variant="secondary" className="text-[10px]">{post.platform.split(",")[0].trim()}</Badge>}
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Current Plan */}
      {clientData && (
        <button
          className="card-elevated p-5 flex items-center justify-between w-full text-left hover:shadow-lifted transition-all"
          onClick={() => navigate("/client/brand-profile?tab=plan")}
        >
          <div>
            <p className="text-[10px] text-muted-foreground uppercase tracking-widest font-semibold">Current Plan</p>
            <p className="font-bold text-foreground mt-1">{(clientData as any).plans?.name || "No plan assigned"}</p>
          </div>
          <Badge className="bg-primary/10 text-primary border-0">Active</Badge>
        </button>
      )}

      {/* Recommended */}
      {(recommendedItem || newestItem) && (
        <section>
          <SectionHeader title="Recommended for You" icon={<Sparkles className="h-5 w-5 text-warning" />} />
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recommendedItem && (
              <button className="card-elevated p-5 space-y-3 text-left hover:shadow-lifted transition-all ring-1 ring-primary/10" onClick={() => navigate("/client/brand-profile?tab=plan")}>
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{(recommendedItem as any).icon || "⭐"}</span>
                  <Badge className="bg-primary/10 text-primary border-0 text-[10px]">Recommended</Badge>
                </div>
                <h4 className="font-bold text-foreground text-sm">{(recommendedItem as any).name}</h4>
                {(recommendedItem as any).description && <p className="text-xs text-muted-foreground line-clamp-2">{(recommendedItem as any).description}</p>}
                {(recommendedItem as any).price && <p className="text-xs font-semibold text-primary">{(recommendedItem as any).price}</p>}
              </button>
            )}
            {newestItem && (
              <button className="card-elevated p-5 space-y-3 text-left hover:shadow-lifted transition-all" onClick={() => navigate("/client/brand-profile?tab=plan")}>
                <div className="flex items-center gap-2">
                  <span className="text-2xl">{(newestItem as any).icon || "🆕"}</span>
                  <Badge variant="outline" className="text-[10px]">New</Badge>
                </div>
                <h4 className="font-bold text-foreground text-sm">{(newestItem as any).name}</h4>
                {(newestItem as any).description && <p className="text-xs text-muted-foreground line-clamp-2">{(newestItem as any).description}</p>}
                {(newestItem as any).price && <p className="text-xs font-semibold text-primary">{(newestItem as any).price}</p>}
              </button>
            )}
          </div>
        </section>
      )}
      {/* Success Center: focus, onboarding, results. Folded in from its own page (Corey, Oct 2026). */}
      <div className="pt-2">
        <h2 className="text-xl font-bold text-foreground tracking-tight mb-4">Your success plan</h2>
        <SuccessCenter embedded />
      </div>
    </div>
  );
}

// ─── Recently Published Section ─────────────────────────────────────────────

function RecentlyPublishedSection({ clientId }: { clientId: string | null | undefined }) {
  const navigate = useNavigate();

  const { data: posts = [] } = useQuery({
    queryKey: ["client-recently-published", clientId],
    queryFn: async () => {
      const { data } = await supabase
        .from("posts")
        .select("id, title, platform, created_at")
        .eq("client_id", clientId!)
        .in("status_column", ["published", "sent"])
        .order("created_at", { ascending: false })
        .limit(5);
      return data || [];
    },
    enabled: !!clientId,
  });

  if (!clientId || posts.length === 0) return null;

  return (
    <section>
      <SectionHeader title="Recently Published" icon={<CheckCircle2 className="h-5 w-5" />} />
      <div className="card-elevated divide-y divide-border/40">
        {posts.map((post: any) => (
          <div
            key={post.id}
            className="flex items-center justify-between px-4 py-3 hover:bg-muted/30 cursor-pointer transition-colors"
            onClick={() => navigate(`/pipeline`)}
          >
            <div className="flex items-center gap-3">
              <div className="h-1.5 w-1.5 rounded-full bg-emerald-500 shrink-0" />
              <span className="text-sm font-medium text-foreground">{post.title}</span>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {post.platform && <Badge variant="secondary" className="text-[10px] hidden sm:inline-flex">{post.platform.split(",")[0].trim()}</Badge>}
              <span className="text-[11px] text-muted-foreground">{format(new Date(post.created_at), "MMM d")}</span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ─── Recent Activity Section ─────────────────────────────────────────────────

function RecentActivitySection({ clientId }: { clientId: string | null | undefined }) {
  const [limit, setLimit] = useState(10);

  const { data: activities = [] } = useQuery({
    queryKey: ["client-activity-dashboard", clientId, limit],
    queryFn: async () => {
      const { data } = await supabase
        .from("client_activity")
        .select("*")
        .eq("client_id", clientId!)
        .order("created_at", { ascending: false })
        .limit(limit);
      return (data || []) as Array<{
        id: string;
        activity_type: string;
        title: string;
        description: string | null;
        created_at: string;
        visible_to_client: boolean;
      }>;
    },
    enabled: !!clientId,
  });

  if (!clientId || activities.length === 0) return null;

  return (
    <section>
      <SectionHeader title="Recent Activity" icon={<Activity className="h-5 w-5" />} />
      <ActivityTimeline
        activities={activities}
        isSSRole={false}
        hasMore={activities.length === limit}
        onLoadMore={() => setLimit((l) => l + 10)}
      />
    </section>
  );
}

// ─── Main Dashboard ──────────────────────────────────────────────────────────

export default function Dashboard() {
  const { isSSRole, isSSAdmin, isSSManager, roles, loading } = useAuth();
  if (loading) return <div className="flex items-center justify-center h-full"><div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" /></div>;
  if (isSSAdmin) return <SSAdminDashboard />;
  if (isSSManager) return <WorkQueueDashboard />;
  if (roles.includes("ss_team") || roles.includes("ss_ops")) return <DesignerDashboard />;
  if (isSSRole)  return <WorkQueueDashboard />;
  return <ClientDashboard />;
}
