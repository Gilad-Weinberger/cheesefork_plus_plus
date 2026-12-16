// Generated from the live schema (Supabase MCP generate_typescript_types). Do not edit.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  public: {
    Tables: {
      app_config: {
        Row: {
          key: string
          updated_at: string
          value: NonNullable<Json>
        }
        ComputedFields: never
        Insert: {
          key: string
          updated_at?: string
          value: NonNullable<Json>
        }
        Update: {
          key?: string
          updated_at?: string
          value?: NonNullable<Json>
        }
        Relationships: []
      }
      assignment_states: {
        Row: {
          archived_at: string | null
          assignment_id: string | null
          id: string
          manual_override: boolean
          notes: Json | null
          notes_version: number
          owner_group_id: string | null
          owner_user_id: string | null
          progress: number
          status: Database["public"]["Enums"]["assignment_status"]
          status_source: string
          task_id: string | null
          updated_at: string
          updated_by: string | null
          version: number
        }
        ComputedFields: never
        Insert: {
          archived_at?: string | null
          assignment_id?: string | null
          id?: string
          manual_override?: boolean
          notes?: Json | null
          notes_version?: number
          owner_group_id?: string | null
          owner_user_id?: string | null
          progress?: number
          status?: Database["public"]["Enums"]["assignment_status"]
          status_source?: string
          task_id?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Update: {
          archived_at?: string | null
          assignment_id?: string | null
          id?: string
          manual_override?: boolean
          notes?: Json | null
          notes_version?: number
          owner_group_id?: string | null
          owner_user_id?: string | null
          progress?: number
          status?: Database["public"]["Enums"]["assignment_status"]
          status_source?: string
          task_id?: string | null
          updated_at?: string
          updated_by?: string | null
          version?: number
        }
        Relationships: [
          {
            foreignKeyName: "assignment_states_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_states_owner_group_id_fkey"
            columns: ["owner_group_id"]
            isOneToOne: false
            referencedRelation: "partner_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_states_owner_user_id_fkey"
            columns: ["owner_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_states_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "custom_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_states_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      assignment_stats: {
        Row: {
          assignment_id: string
          difficulty_hist: number[] | null
          difficulty_mean: number | null
          hours_median: number | null
          hours_p25: number | null
          hours_p75: number | null
          raters: number | null
          refreshed_at: string
          started: number | null
          stuck: number | null
          submitted: number | null
          users_with_state: number | null
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          difficulty_hist?: number[] | null
          difficulty_mean?: number | null
          hours_median?: number | null
          hours_p25?: number | null
          hours_p75?: number | null
          raters?: number | null
          refreshed_at?: string
          started?: number | null
          stuck?: number | null
          submitted?: number | null
          users_with_state?: number | null
        }
        Update: {
          assignment_id?: string
          difficulty_hist?: number[] | null
          difficulty_mean?: number | null
          hours_median?: number | null
          hours_p25?: number | null
          hours_p75?: number | null
          raters?: number | null
          refreshed_at?: string
          started?: number | null
          stuck?: number | null
          submitted?: number | null
          users_with_state?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "assignment_stats_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: true
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
        ]
      }
      assignment_versions: {
        Row: {
          assignment_id: string
          detected_at: string
          field: string
          id: number
          new_value: string | null
          old_value: string | null
          source_feed_id: string | null
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          detected_at?: string
          field: string
          id?: never
          new_value?: string | null
          old_value?: string | null
          source_feed_id?: string | null
        }
        Update: {
          assignment_id?: string
          detected_at?: string
          field?: string
          id?: never
          new_value?: string | null
          old_value?: string | null
          source_feed_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignment_versions_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignment_versions_source_feed_id_fkey"
            columns: ["source_feed_id"]
            isOneToOne: false
            referencedRelation: "feeds"
            referencedColumns: ["id"]
          },
        ]
      }
      assignments: {
        Row: {
          course_id: string
          description_hash: string | null
          description_html: string | null
          due_at: string
          due_changed_at: string | null
          external_id: string | null
          first_seen_at: string
          id: string
          opens_at: string | null
          removed_at: string | null
          semester: string
          source: Database["public"]["Enums"]["assignment_source"]
          title: string
          updated_at: string
          url: string | null
        }
        ComputedFields: never
        Insert: {
          course_id: string
          description_hash?: string | null
          description_html?: string | null
          due_at: string
          due_changed_at?: string | null
          external_id?: string | null
          first_seen_at?: string
          id?: string
          opens_at?: string | null
          removed_at?: string | null
          semester: string
          source: Database["public"]["Enums"]["assignment_source"]
          title: string
          updated_at?: string
          url?: string | null
        }
        Update: {
          course_id?: string
          description_hash?: string | null
          description_html?: string | null
          due_at?: string
          due_changed_at?: string | null
          external_id?: string | null
          first_seen_at?: string
          id?: string
          opens_at?: string | null
          removed_at?: string | null
          semester?: string
          source?: Database["public"]["Enums"]["assignment_source"]
          title?: string
          updated_at?: string
          url?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "assignments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "assignments_semester_fkey"
            columns: ["semester"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["code"]
          },
        ]
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          id: number
          meta: Json | null
          reason: string | null
          target_id: string | null
          target_type: string | null
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          id?: never
          meta?: Json | null
          reason?: string | null
          target_id?: string | null
          target_type?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          id?: never
          meta?: Json | null
          reason?: string | null
          target_id?: string | null
          target_type?: string | null
        }
        Relationships: []
      }
      calendar_events: {
        Row: {
          all_day: boolean
          course_id: string | null
          ends_at: string
          feed_id: string | null
          id: string
          kind: string
          location: string | null
          meta: NonNullable<Json>
          starts_at: string
          title: string
          uid: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          all_day?: boolean
          course_id?: string | null
          ends_at: string
          feed_id?: string | null
          id?: string
          kind: string
          location?: string | null
          meta?: NonNullable<Json>
          starts_at: string
          title: string
          uid: string
          user_id: string
        }
        Update: {
          all_day?: boolean
          course_id?: string | null
          ends_at?: string
          feed_id?: string | null
          id?: string
          kind?: string
          location?: string | null
          meta?: NonNullable<Json>
          starts_at?: string
          title?: string
          uid?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "calendar_events_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_feed_id_fkey"
            columns: ["feed_id"]
            isOneToOne: false
            referencedRelation: "feeds"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "calendar_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      courses: {
        Row: {
          color_index: number
          credits: number | null
          faculty: string | null
          id: string
          name_en: string | null
          name_he: string
          number: string
          origin: string
          sap_number: string | null
          semester: string
          staff: NonNullable<Json>
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          color_index: number
          credits?: number | null
          faculty?: string | null
          id?: string
          name_en?: string | null
          name_he: string
          number: string
          origin?: string
          sap_number?: string | null
          semester: string
          staff?: NonNullable<Json>
          updated_at?: string
        }
        Update: {
          color_index?: number
          credits?: number | null
          faculty?: string | null
          id?: string
          name_en?: string | null
          name_he?: string
          number?: string
          origin?: string
          sap_number?: string | null
          semester?: string
          staff?: NonNullable<Json>
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "courses_semester_fkey"
            columns: ["semester"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["code"]
          },
        ]
      }
      custom_tasks: {
        Row: {
          course_id: string | null
          created_at: string
          deleted_at: string | null
          due_at: string | null
          estimate_hours: number | null
          id: string
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          course_id?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          estimate_hours?: number | null
          id?: string
          title: string
          user_id: string
        }
        Update: {
          course_id?: string | null
          created_at?: string
          deleted_at?: string | null
          due_at?: string | null
          estimate_hours?: number | null
          id?: string
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "custom_tasks_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "custom_tasks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      enrollments: {
        Row: {
          color_override: number | null
          course_id: string
          created_at: string
          hidden: boolean
          source: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          color_override?: number | null
          course_id: string
          created_at?: string
          hidden?: boolean
          source: string
          user_id: string
        }
        Update: {
          color_override?: number | null
          course_id?: string
          created_at?: string
          hidden?: boolean
          source?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "enrollments_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "enrollments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feed_observations: {
        Row: {
          assignment_id: string
          due_at: string
          feed_id: string
          missed_polls: number
          opens_at: string | null
          seen_at: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          due_at: string
          feed_id: string
          missed_polls?: number
          opens_at?: string | null
          seen_at?: string
        }
        Update: {
          assignment_id?: string
          due_at?: string
          feed_id?: string
          missed_polls?: number
          opens_at?: string | null
          seen_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "feed_observations_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feed_observations_feed_id_fkey"
            columns: ["feed_id"]
            isOneToOne: false
            referencedRelation: "feeds"
            referencedColumns: ["id"]
          },
        ]
      }
      feeds: {
        Row: {
          consecutive_auth_failures: number
          consecutive_failures: number
          created_at: string
          display_mask: string
          etag: string | null
          host: string
          id: string
          kind: Database["public"]["Enums"]["feed_kind"]
          last_error_at: string | null
          last_error_class: string | null
          last_hash: string | null
          last_modified: string | null
          last_ok_at: string | null
          last_polled_at: string | null
          lease_until: string | null
          next_poll_at: string
          secret_id: string
          semester: string | null
          status: Database["public"]["Enums"]["feed_status"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          consecutive_auth_failures?: number
          consecutive_failures?: number
          created_at?: string
          display_mask: string
          etag?: string | null
          host: string
          id?: string
          kind: Database["public"]["Enums"]["feed_kind"]
          last_error_at?: string | null
          last_error_class?: string | null
          last_hash?: string | null
          last_modified?: string | null
          last_ok_at?: string | null
          last_polled_at?: string | null
          lease_until?: string | null
          next_poll_at?: string
          secret_id: string
          semester?: string | null
          status?: Database["public"]["Enums"]["feed_status"]
          user_id: string
        }
        Update: {
          consecutive_auth_failures?: number
          consecutive_failures?: number
          created_at?: string
          display_mask?: string
          etag?: string | null
          host?: string
          id?: string
          kind?: Database["public"]["Enums"]["feed_kind"]
          last_error_at?: string | null
          last_error_class?: string | null
          last_hash?: string | null
          last_modified?: string | null
          last_ok_at?: string | null
          last_polled_at?: string | null
          lease_until?: string | null
          next_poll_at?: string
          secret_id?: string
          semester?: string | null
          status?: Database["public"]["Enums"]["feed_status"]
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feeds_semester_fkey"
            columns: ["semester"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["code"]
          },
          {
            foreignKeyName: "feeds_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      google_integrations: {
        Row: {
          channels: NonNullable<Json>
          connected_at: string
          google_sub: string
          overlay_calendar_ids: string[]
          refresh_secret_id: string
          status: string
          sync_tokens: NonNullable<Json>
          user_id: string
          write_calendar_id: string | null
        }
        ComputedFields: never
        Insert: {
          channels?: NonNullable<Json>
          connected_at?: string
          google_sub: string
          overlay_calendar_ids?: string[]
          refresh_secret_id: string
          status?: string
          sync_tokens?: NonNullable<Json>
          user_id: string
          write_calendar_id?: string | null
        }
        Update: {
          channels?: NonNullable<Json>
          connected_at?: string
          google_sub?: string
          overlay_calendar_ids?: string[]
          refresh_secret_id?: string
          status?: string
          sync_tokens?: NonNullable<Json>
          user_id?: string
          write_calendar_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "google_integrations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ics_out_tokens: {
        Row: {
          created_at: string
          id: string
          include_lessons: boolean
          revoked_at: string | null
          token_hash: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          include_lessons?: boolean
          revoked_at?: string | null
          token_hash: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          include_lessons?: boolean
          revoked_at?: string | null
          token_hash?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ics_out_tokens_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      idempotency_keys: {
        Row: {
          created_at: string
          key: string
          response: NonNullable<Json>
          route: string
          status_code: number
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          key: string
          response: NonNullable<Json>
          route: string
          status_code: number
          user_id: string
        }
        Update: {
          created_at?: string
          key?: string
          response?: NonNullable<Json>
          route?: string
          status_code?: number
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "idempotency_keys_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      ingest_runs: {
        Row: {
          errors: NonNullable<Json>
          feeds_claimed: number
          feeds_failed: number
          feeds_ok: number
          feeds_skipped: number
          finished_at: string | null
          id: number
          items_upserted: number
          started_at: string
        }
        ComputedFields: never
        Insert: {
          errors?: NonNullable<Json>
          feeds_claimed?: number
          feeds_failed?: number
          feeds_ok?: number
          feeds_skipped?: number
          finished_at?: string | null
          id?: never
          items_upserted?: number
          started_at?: string
        }
        Update: {
          errors?: NonNullable<Json>
          feeds_claimed?: number
          feeds_failed?: number
          feeds_ok?: number
          feeds_skipped?: number
          finished_at?: string | null
          id?: never
          items_upserted?: number
          started_at?: string
        }
        Relationships: []
      }
      insight_votes: {
        Row: {
          insight_id: string
          user_id: string
          value: number
        }
        ComputedFields: never
        Insert: {
          insight_id: string
          user_id: string
          value: number
        }
        Update: {
          insight_id?: string
          user_id?: string
          value?: number
        }
        Relationships: [
          {
            foreignKeyName: "insight_votes_insight_id_fkey"
            columns: ["insight_id"]
            isOneToOne: false
            referencedRelation: "insights"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insight_votes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      insights: {
        Row: {
          anon_seed: string
          assignment_id: string
          author_id: string
          body: string
          created_at: string
          deleted_at: string | null
          down: number
          edited_at: string | null
          hidden_at: string | null
          hidden_reason: string | null
          id: string
          is_anonymous: boolean
          needs_review: boolean
          tag: Database["public"]["Enums"]["insight_tag"]
          up: number
        }
        ComputedFields: never
        Insert: {
          anon_seed: string
          assignment_id: string
          author_id: string
          body: string
          created_at?: string
          deleted_at?: string | null
          down?: number
          edited_at?: string | null
          hidden_at?: string | null
          hidden_reason?: string | null
          id?: string
          is_anonymous: boolean
          needs_review?: boolean
          tag: Database["public"]["Enums"]["insight_tag"]
          up?: number
        }
        Update: {
          anon_seed?: string
          assignment_id?: string
          author_id?: string
          body?: string
          created_at?: string
          deleted_at?: string | null
          down?: number
          edited_at?: string | null
          hidden_at?: string | null
          hidden_reason?: string | null
          id?: string
          is_anonymous?: boolean
          needs_review?: boolean
          tag?: Database["public"]["Enums"]["insight_tag"]
          up?: number
        }
        Relationships: [
          {
            foreignKeyName: "insights_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "insights_author_id_fkey"
            columns: ["author_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      notifications: {
        Row: {
          channel_state: NonNullable<Json>
          created_at: string
          id: number
          kind: string
          payload: NonNullable<Json>
          read_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          channel_state?: NonNullable<Json>
          created_at?: string
          id?: never
          kind: string
          payload: NonNullable<Json>
          read_at?: string | null
          user_id: string
        }
        Update: {
          channel_state?: NonNullable<Json>
          created_at?: string
          id?: never
          kind?: string
          payload?: NonNullable<Json>
          read_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_groups: {
        Row: {
          assignment_id: string | null
          course_id: string | null
          created_at: string
          created_by: string
          id: string
          scope: string
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          course_id?: string | null
          created_at?: string
          created_by: string
          id?: string
          scope: string
        }
        Update: {
          assignment_id?: string | null
          course_id?: string | null
          created_at?: string
          created_by?: string
          id?: string
          scope?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_groups_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_groups_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_groups_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_invites: {
        Row: {
          assignment_id: string | null
          course_id: string | null
          created_at: string
          email: string | null
          expires_at: string
          group_id: string | null
          id: string
          inviter_id: string
          token_hash: string
          used_at: string | null
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          course_id?: string | null
          created_at?: string
          email?: string | null
          expires_at: string
          group_id?: string | null
          id?: string
          inviter_id: string
          token_hash: string
          used_at?: string | null
        }
        Update: {
          assignment_id?: string | null
          course_id?: string | null
          created_at?: string
          email?: string | null
          expires_at?: string
          group_id?: string | null
          id?: string
          inviter_id?: string
          token_hash?: string
          used_at?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "partner_invites_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_invites_course_id_fkey"
            columns: ["course_id"]
            isOneToOne: false
            referencedRelation: "courses"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_invites_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "partner_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_invites_inviter_id_fkey"
            columns: ["inviter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      partner_members: {
        Row: {
          group_id: string
          joined_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          group_id: string
          joined_at?: string
          user_id: string
        }
        Update: {
          group_id?: string
          joined_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "partner_members_group_id_fkey"
            columns: ["group_id"]
            isOneToOne: false
            referencedRelation: "partner_groups"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "partner_members_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      personal_estimates: {
        Row: {
          assignment_id: string
          hours: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          hours: number
          updated_at?: string
          user_id: string
        }
        Update: {
          assignment_id?: string
          hours?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "personal_estimates_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "personal_estimates_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          current_semester: string | null
          deleted_at: string | null
          display_name: string
          grammatical_gender: string | null
          id: string
          integrity_ack_at: string | null
          locale: string
          onboarded_at: string | null
          prefs: NonNullable<Json>
          role: Database["public"]["Enums"]["user_role"]
          technion_email: string | null
          technion_verified_at: string | null
          theme: string
        }
        ComputedFields: never
        Insert: {
          avatar_url?: string | null
          created_at?: string
          current_semester?: string | null
          deleted_at?: string | null
          display_name: string
          grammatical_gender?: string | null
          id: string
          integrity_ack_at?: string | null
          locale?: string
          onboarded_at?: string | null
          prefs?: NonNullable<Json>
          role?: Database["public"]["Enums"]["user_role"]
          technion_email?: string | null
          technion_verified_at?: string | null
          theme?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          current_semester?: string | null
          deleted_at?: string | null
          display_name?: string
          grammatical_gender?: string | null
          id?: string
          integrity_ack_at?: string | null
          locale?: string
          onboarded_at?: string | null
          prefs?: NonNullable<Json>
          role?: Database["public"]["Enums"]["user_role"]
          technion_email?: string | null
          technion_verified_at?: string | null
          theme?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_current_semester_fkey"
            columns: ["current_semester"]
            isOneToOne: false
            referencedRelation: "semesters"
            referencedColumns: ["code"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_agent: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_agent?: string | null
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_agent?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      rate_limits: {
        Row: {
          count: number
          key: string
          window_start: string
        }
        ComputedFields: never
        Insert: {
          count?: number
          key: string
          window_start: string
        }
        Update: {
          count?: number
          key?: string
          window_start?: string
        }
        Relationships: []
      }
      ratings: {
        Row: {
          assignment_id: string
          created_at: string
          difficulty: number | null
          hours: number | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          created_at?: string
          difficulty?: number | null
          hours?: number | null
          user_id: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          difficulty?: number | null
          hours?: number | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "ratings_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "ratings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      reports: {
        Row: {
          created_at: string
          id: string
          insight_id: string
          note: string | null
          reason: string
          reporter_id: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          insight_id: string
          note?: string | null
          reason: string
          reporter_id: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          id?: string
          insight_id?: string
          note?: string | null
          reason?: string
          reporter_id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "reports_insight_id_fkey"
            columns: ["insight_id"]
            isOneToOne: false
            referencedRelation: "insights"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_reporter_id_fkey"
            columns: ["reporter_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "reports_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      semesters: {
        Row: {
          catalog_version: string | null
          code: string
          ends_on: string
          moodle_host: string
          name_en: string
          name_he: string
          starts_on: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          catalog_version?: string | null
          code: string
          ends_on: string
          moodle_host: string
          name_en: string
          name_he: string
          starts_on: string
          updated_at?: string
        }
        Update: {
          catalog_version?: string | null
          code?: string
          ends_on?: string
          moodle_host?: string
          name_en?: string
          name_he?: string
          starts_on?: string
          updated_at?: string
        }
        Relationships: []
      }
      technion_otps: {
        Row: {
          attempts: number
          code_hash: string
          email: string
          expires_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          attempts?: number
          code_hash: string
          email: string
          expires_at: string
          user_id: string
        }
        Update: {
          attempts?: number
          code_hash?: string
          email?: string
          expires_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "technion_otps_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_assignment_overrides: {
        Row: {
          assignment_id: string
          created_at: string
          due_at: string
          origin: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id: string
          created_at?: string
          due_at: string
          origin: string
          user_id: string
        }
        Update: {
          assignment_id?: string
          created_at?: string
          due_at?: string
          origin?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_assignment_overrides_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "user_assignment_overrides_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      work_blocks: {
        Row: {
          assignment_id: string | null
          created_at: string
          done: boolean
          ends_at: string
          gcal_event_id: string | null
          id: string
          note: string | null
          starts_at: string
          sync_state: string
          task_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          assignment_id?: string | null
          created_at?: string
          done?: boolean
          ends_at: string
          gcal_event_id?: string | null
          id?: string
          note?: string | null
          starts_at: string
          sync_state?: string
          task_id?: string | null
          user_id: string
        }
        Update: {
          assignment_id?: string | null
          created_at?: string
          done?: boolean
          ends_at?: string
          gcal_event_id?: string | null
          id?: string
          note?: string | null
          starts_at?: string
          sync_state?: string
          task_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "work_blocks_assignment_id_fkey"
            columns: ["assignment_id"]
            isOneToOne: false
            referencedRelation: "assignments"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_blocks_task_id_fkey"
            columns: ["task_id"]
            isOneToOne: false
            referencedRelation: "custom_tasks"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "work_blocks_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      assignment_pulse: { Args: { p_assignment_id: string }; Returns: Json }
      claim_due_feeds: {
        Args: { p_limit?: number }
        Returns: {
          consecutive_auth_failures: number
          consecutive_failures: number
          created_at: string
          display_mask: string
          etag: string | null
          host: string
          id: string
          kind: Database["public"]["Enums"]["feed_kind"]
          last_error_at: string | null
          last_error_class: string | null
          last_hash: string | null
          last_modified: string | null
          last_ok_at: string | null
          last_polled_at: string | null
          lease_until: string | null
          next_poll_at: string
          secret_id: string
          semester: string | null
          status: Database["public"]["Enums"]["feed_status"]
          user_id: string
        }[]
        SetofOptions: {
          from: "*"
          to: "feeds"
          isOneToOne: false
          isSetofReturn: true
        }
      }
      create_feed: {
        Args: {
          p_display_mask: string
          p_host: string
          p_kind: Database["public"]["Enums"]["feed_kind"]
          p_secret: string
          p_semester: string
          p_user_id: string
        }
        Returns: string
      }
      feed_coverage: {
        Args: { p_feed_id: string }
        Returns: {
          covered: boolean
          interval_minutes: number
        }[]
      }
      get_assignment_insights: {
        Args: { p_assignment_id: string; p_before?: string; p_limit?: number }
        Returns: {
          anon_seed: string
          author_avatar: string
          author_id: string
          author_name: string
          body: string
          created_at: string
          created_day: string
          down: number
          id: string
          is_anonymous: boolean
          mine: boolean
          needs_review: boolean
          tag: Database["public"]["Enums"]["insight_tag"]
          up: number
        }[]
      }
      ingest_apply_assignments: {
        Args: { p_feed_id: string; p_items: Json }
        Returns: Json
      }
      ingest_apply_moodle_status: {
        Args: { p_feed_id: string; p_pending: string[]; p_submitted: string[] }
        Returns: Json
      }
      ingest_replace_calendar_events: {
        Args: { p_events: Json; p_feed_id: string }
        Returns: number
      }
      maintenance_cleanup: { Args: Record<PropertyKey, never>; Returns: Json }
      rate_limit_hit: {
        Args: { p_key: string; p_max: number; p_window_seconds: number }
        Returns: Json
      }
      read_feed_secret: { Args: { p_feed_id: string }; Returns: string }
      replace_feed_secret: {
        Args: {
          p_display_mask: string
          p_feed_id: string
          p_host: string
          p_secret: string
        }
        Returns: undefined
      }
    }
    Enums: {
      assignment_source: "moodle" | "grpp" | "webwork" | "manual"
      assignment_status:
        | "not_started"
        | "stuck"
        | "in_progress"
        | "final_touches"
        | "submitted"
      feed_kind:
        | "moodle"
        | "grpp"
        | "cheesefork"
        | "ics"
        | "extension"
        | "moodle_ws"
      feed_status: "ok" | "degraded" | "broken" | "expired" | "disabled"
      insight_tag: "tip" | "pitfall" | "resource" | "clarification" | "errata"
      user_role: "user" | "verified" | "moderator" | "admin"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      assignment_source: ["moodle", "grpp", "webwork", "manual"],
      assignment_status: [
        "not_started",
        "stuck",
        "in_progress",
        "final_touches",
        "submitted",
      ],
      feed_kind: [
        "moodle",
        "grpp",
        "cheesefork",
        "ics",
        "extension",
        "moodle_ws",
      ],
      feed_status: ["ok", "degraded", "broken", "expired", "disabled"],
      insight_tag: ["tip", "pitfall", "resource", "clarification", "errata"],
      user_role: ["user", "verified", "moderator", "admin"],
    },
  },
} as const
