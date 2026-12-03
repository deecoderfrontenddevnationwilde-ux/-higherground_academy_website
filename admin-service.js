window.AdminService = (function () {
    "use strict";

    var status = "loading";
    var records = {
        users: [],
        requests: [],
        applications: [],
        submissions: [],
        notifications: [],
        activity: []
    };

    function clone(value) {
        return JSON.parse(JSON.stringify(value));
    }

    function categoryLabel(category) {
        return {
            admission_application: "Admission Applications",
            contact_message: "Contact Messages",
            general_inquiry: "General Inquiries",
            course_inquiry: "Course and Programme Inquiries",
            other_request: "Other Requests"
        }[category] || "Other Requests";
    }

    function mapRecords(submissions) {
        records.submissions = submissions.slice().sort(function (a, b) {
            return new Date(b.submittedAt) - new Date(a.submittedAt);
        });
        records.requests = records.submissions.filter(function (item) {
            return item.category !== "admission_application";
        }).map(function (item) {
            return {
                id: item.id,
                name: item.name,
                email: item.email,
                phone: item.phone,
                category: categoryLabel(item.category),
                description: [item.subject, item.message].filter(Boolean).join(" — ") || item.description || "Website submission",
                submittedAt: item.submittedAt,
                status: item.status
            };
        });
        records.applications = records.submissions.filter(function (item) {
            return item.category === "admission_application";
        }).map(function (item) {
            var fields = item.fields || {};
            return {
                id: item.id,
                name: fields.student_name || item.name,
                email: item.email,
                phone: item.phone,
                jambNumber: fields.jamb_number || "",
                institution: fields.previous_school || "",
                course: fields.class_applying_for || "",
                utmeScore: fields.utme_score || "",
                olevelResults: fields.olevel_results || "",
                submittedAt: item.submittedAt,
                status: item.status,
                documents: item.documents || [],
                notes: (item.notes || []).map(function (note) { return note.text; }).join("\n")
            };
        });
        records.notifications = records.submissions.map(function (item) {
            var type = item.category === "admission_application" ? "application" : "request";
            return {
                id: item.id,
                type: type,
                title: "New " + (type === "application" ? "admission application" : "website submission"),
                description: [item.name, categoryLabel(item.category), item.subject].filter(Boolean).join(" · "),
                createdAt: item.submittedAt,
                read: Boolean(item.notificationRead),
                target: "submissions",
                recordId: item.id
            };
        });
        records.activity = records.submissions.reduce(function (all, item) {
            (item.history || []).forEach(function (entry, index) {
                all.push({
                    id: item.id + ":" + index,
                    type: entry.action === "Submission received" ? (item.category === "admission_application" ? "application" : "request") : "system",
                    actor: entry.actor || "Administrator",
                    action: entry.action,
                    detail: [item.name, entry.detail || entry.status].filter(Boolean).join(" · "),
                    createdAt: entry.createdAt
                });
            });
            return all;
        }, []).sort(function (a, b) {
            return new Date(b.createdAt) - new Date(a.createdAt);
        });
    }

    function refresh() {
        status = "loading";
        return window.SubmissionStore.list().then(function (submissions) {
            mapRecords(submissions);
            status = "connected";
            return true;
        }).catch(function (error) {
            status = "error";
            throw error;
        });
    }

    function update(collection, id, updates) {
        if (collection === "users") {
            return Promise.reject(new Error("User accounts are not part of the website submission forms."));
        }
        if (collection === "notifications") {
            return window.SubmissionStore.update(id, { notificationRead: Boolean(updates.read) }).then(refresh);
        }
        var changes = Object.assign({}, updates);
        if (collection === "requests" && changes.category) {
            var category = {
                "Contact Messages": "contact_message",
                "General Inquiries": "general_inquiry",
                "Course and Programme Inquiries": "course_inquiry",
                "Other Requests": "other_request",
                Admissions: "general_inquiry",
                "Fees & Payment": "contact_message",
                "CBT Centre": "contact_message",
                "School Tour": "other_request",
                Boarding: "other_request"
            };
            changes.category = category[changes.category] || changes.category;
        }
        if (collection === "requests" && Object.prototype.hasOwnProperty.call(changes, "description")) {
            changes.message = changes.description;
            delete changes.description;
        }
        if (collection === "applications" && changes.status === "under-review") {
            changes.status = "in-progress";
        }
        if (typeof changes.notes === "string") {
            changes.note = changes.notes;
            delete changes.notes;
        }
        return window.SubmissionStore.update(id, changes).then(refresh);
    }

    function remove(collection, id) {
        if (collection === "users") {
            return Promise.reject(new Error("User accounts are not part of the website submission forms."));
        }
        return window.SubmissionStore.remove(id).then(refresh);
    }

    function markNotificationsRead() {
        return window.SubmissionStore.markAllRead().then(refresh);
    }

    return {
        initialize: refresh,
        refresh: refresh,
        list: function (collection) { return clone(records[collection] || []); },
        snapshot: function () { return clone(records); },
        update: update,
        updateSubmission: function (id, changes) { return window.SubmissionStore.update(id, changes).then(refresh); },
        remove: remove,
        markNotificationsRead: markNotificationsRead,
        readDocument: window.SubmissionStore.readDocument,
        connectionStatus: function () { return status; }
    };
}());
