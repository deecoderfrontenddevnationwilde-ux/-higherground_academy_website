(function () {
    "use strict";

    var service = window.AdminService;
    var pageContent = document.getElementById("page-content");
    var modalRoot = document.getElementById("modal-root");
    var toastRegion = document.getElementById("toast-region");
    var state = {
        view: "overview",
        search: "",
        filters: { requests: "all", requestCategory: "all", admissions: "all", users: "all", activity: "all", submissionCategory: "all", submissionStatus: "all" },
        pages: { requests: 1, admissions: 1, users: 1, activity: 1, submissions: 1 },
        chartRange: "7",
        submissionSort: "newest",
        pendingDelete: null,
        apiError: ""
    };

    var viewTitles = {
        overview: "Overview",
        submissions: "All Submissions",
        requests: "User Requests",
        admissions: "Admission Applications",
        users: "User Management",
        activity: "Activity & Alerts",
        settings: "Settings"
    };
    var requestStatuses = ["new", "pending", "in-progress", "resolved", "rejected"];
    var applicationStatuses = ["new", "pending", "in-progress", "resolved", "rejected", "approved"];
    var submissionCategories = [
        { value: "admission_application", label: "Admission Applications" },
        { value: "contact_message", label: "Contact Messages" },
        { value: "general_inquiry", label: "General Inquiries" },
        { value: "course_inquiry", label: "Course and Programme Inquiries" },
        { value: "other_request", label: "Other Requests" }
    ];
    var submissionStatuses = ["new", "pending", "in-progress", "resolved", "rejected"];

    function escapeHtml(value) {
        return String(value == null ? "" : value).replace(/[&<>"']/g, function (character) {
            return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[character];
        });
    }

    function formatDate(value, includeTime) {
        if (!value) return "—";
        var date = new Date(value);
        if (Number.isNaN(date.getTime())) return escapeHtml(value);
        var options = includeTime
            ? { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }
            : { month: "short", day: "numeric", year: "numeric" };
        return new Intl.DateTimeFormat("en", options).format(date);
    }

    function relativeDate(value) {
        var date = new Date(value);
        if (Number.isNaN(date.getTime())) return "Date unavailable";
        var days = Math.floor((Date.now() - date.getTime()) / 86400000);
        if (days < 1) return "Today";
        if (days === 1) return "Yesterday";
        return days + " days ago";
    }

    function initials(name) {
        return String(name || "").split(/\s+/).filter(Boolean).slice(0, 2).map(function (part) {
            return part.charAt(0);
        }).join("").toUpperCase();
    }

    function statusLabel(status) {
        return {
            new: "New",
            "in-progress": "In progress",
            "under-review": "Under review",
            pending: "Pending",
            resolved: "Resolved",
            rejected: "Rejected",
            approved: "Approved",
            active: "Active",
            suspended: "Suspended"
        }[status] || status;
    }

    function statusBadge(status) {
        return '<span class="status-badge status-' + escapeHtml(status) + '"><span></span>' + escapeHtml(statusLabel(status)) + "</span>";
    }

    function recordById(collection, id) {
        return service.list(collection).find(function (record) { return record.id === id; });
    }

    function notify(message, type) {
        var item = document.createElement("div");
        item.className = "toast toast-" + (type || "success");
        item.innerHTML = '<i class="bx ' + (type === "error" ? "bx-error-circle" : "bx-check-circle") + '"></i><span>' + escapeHtml(message) + "</span>";
        toastRegion.appendChild(item);
        window.setTimeout(function () {
            item.classList.add("toast-leaving");
            window.setTimeout(function () { item.remove(); }, 220);
        }, 3300);
    }

    function updateHeader() {
        document.getElementById("current-title").textContent = viewTitles[state.view];
        document.querySelectorAll(".side-nav [data-view]").forEach(function (button) {
            button.classList.toggle("active", button.dataset.view === state.view);
        });
        var data = service.snapshot();
        document.getElementById("submission-nav-count").textContent = String(data.submissions.filter(function (item) { return item.status === "new"; }).length);
        document.getElementById("request-nav-count").textContent = String(data.requests.filter(function (item) { return item.status === "pending"; }).length);
        document.getElementById("admission-nav-count").textContent = String(data.applications.filter(function (item) { return item.status === "pending"; }).length);
        var unread = data.notifications.filter(function (item) { return !item.read; }).length;
        document.getElementById("activity-nav-dot").hidden = unread === 0;
        document.getElementById("notification-indicator").hidden = unread === 0;
        var status = service.connectionStatus();
        var statusLabel = status === "connected" ? "Ready on this device" : status === "loading" ? "Opening local storage" : status === "error" ? "Storage error" : "Not available";
        document.getElementById("sidebar-storage-status").textContent = statusLabel;
        document.getElementById("sidebar-storage-dot").className = "connection-dot connection-" + status;
        document.getElementById("sidebar-storage-dot").setAttribute("aria-label", "Local submission storage " + statusLabel.toLowerCase());
    }

    function sectionHeading(title, description, actions) {
        return '<div class="section-heading"><div><p class="eyebrow">ADMINISTRATION</p><h2>' + title + '</h2><p>' + description + '</p></div>' + (actions || "") + "</div>";
    }

    function metricCard(label, value, icon, tone) {
        return '<article class="metric-card"><div class="metric-top"><span class="metric-icon ' + tone + '"><i class="bx ' + icon + '"></i></span></div><p>' + label + '</p><strong>' + value + "</strong></article>";
    }

    function activityRow(item) {
        var icon = { approved: "bx-check", resolved: "bx-check-double", review: "bx-file", note: "bx-note", user: "bx-user", system: "bx-grid-alt" }[item.type] || "bx-bell";
        return '<div class="activity-row"><span class="activity-icon activity-' + escapeHtml(item.type) + '"><i class="bx ' + icon + '"></i></span><div class="activity-copy"><p><strong>' + escapeHtml(item.actor) + '</strong> ' + escapeHtml(item.action) + '</p><span>' + escapeHtml(item.detail) + '</span></div><time>' + escapeHtml(relativeDate(item.createdAt)) + "</time></div>";
    }

    function miniApplicationRow(application) {
        return '<tr><td><span class="table-id">' + escapeHtml(application.id) + '</span></td><td><span class="person-cell"><span class="avatar avatar-small">' + escapeHtml(initials(application.name)) + '</span><span><strong>' + escapeHtml(application.name) + '</strong><small>' + escapeHtml(application.email) + '</small></span></span></td><td>' + escapeHtml(application.course) + '</td><td>' + escapeHtml(formatDate(application.submittedAt)) + '</td><td>' + statusBadge(application.status) + '</td><td><button class="text-action" type="button" data-action="view-record" data-collection="applications" data-id="' + escapeHtml(application.id) + '">Review <i class="bx bx-right-arrow-alt"></i></button></td></tr>';
    }

    function renderChart(chart) {
        var max = Math.max.apply(null, chart.map(function (item) { return item.requests + item.applications; }).concat([1]));
        var tick = Math.ceil(max / 3);
        var bars = chart.map(function (item) {
            var requestHeight = item.requests ? Math.max(2, Math.round(item.requests / max * 100)) : 0;
            var applicationHeight = item.applications ? Math.max(2, Math.round(item.applications / max * 100)) : 0;
            return '<div class="chart-column" aria-label="' + escapeHtml(item.day + ": " + item.requests + " requests, " + item.applications + " applications") + '"><div class="bar-stack"><span class="bar bar-requests" style="height:' + requestHeight + '%"></span><span class="bar bar-applications" style="height:' + applicationHeight + '%"></span></div><span class="chart-day">' + escapeHtml(item.day) + "</span></div>";
        }).join("");
        return '<div class="chart-area"><div class="chart-y-labels"><span>' + tick * 3 + "</span><span>" + tick * 2 + "</span><span>" + tick + '</span><span>0</span></div><div class="chart-plot"><div class="chart-grid-lines"><span></span><span></span><span></span><span></span></div><div class="chart-columns">' + bars + "</div></div></div>";
    }

    function submissionChartData(data) {
        var range = Number(state.chartRange);
        var today = new Date();
        today.setHours(0, 0, 0, 0);
        var days = [];
        var bucketSize = range === 7 ? 1 : 6;
        var bucketCount = range === 7 ? 7 : 5;
        function dateKey(date) {
            return date.getFullYear() + "-" + String(date.getMonth() + 1).padStart(2, "0") + "-" + String(date.getDate()).padStart(2, "0");
        }
        function shortDate(date) {
            return new Intl.DateTimeFormat("en", { month: "numeric", day: "numeric" }).format(date);
        }
        for (var index = 0; index < bucketCount; index++) {
            var startOffset = range - 1 - index * bucketSize;
            var endOffset = Math.max(0, startOffset - bucketSize + 1);
            var startDate = new Date(today);
            startDate.setDate(startDate.getDate() - startOffset);
            var endDate = new Date(today);
            endDate.setDate(endDate.getDate() - endOffset);
            days.push({
                start: dateKey(startDate),
                end: dateKey(endDate),
                day: range === 7 ? new Intl.DateTimeFormat("en", { weekday: "short" }).format(startDate) : shortDate(startDate) + "–" + shortDate(endDate),
                requests: 0,
                applications: 0
            });
        }
        function addRecords(collection, key) {
            collection.forEach(function (record) {
                var date = new Date(record.submittedAt);
                if (Number.isNaN(date.getTime())) return;
                var recordDate = dateKey(date);
                var bucket = days.find(function (item) { return recordDate >= item.start && recordDate <= item.end; });
                if (bucket) bucket[key]++;
            });
        }
        addRecords(data.requests, "requests");
        addRecords(data.applications, "applications");
        return days;
    }

    function renderOverview() {
        var data = service.snapshot();
        var submissions = data.submissions;
        var counts = {
            users: data.users.length,
            requests: data.requests.length,
            applications: data.applications.length,
            pending: data.requests.filter(function (item) { return item.status === "pending"; }).length,
            pendingApplications: data.applications.filter(function (item) { return item.status === "pending"; }).length,
            approved: data.applications.filter(function (item) { return item.status === "approved"; }).length,
            rejected: data.applications.filter(function (item) { return item.status === "rejected"; }).length,
            totalSubmissions: submissions.length,
            newSubmissions: submissions.filter(function (item) { return item.status === "new"; }).length,
            pendingSubmissions: submissions.filter(function (item) { return item.status === "pending"; }).length,
            admissionSubmissions: submissions.filter(function (item) { return item.category === "admission_application"; }).length,
            contactMessages: submissions.filter(function (item) { return item.category === "contact_message"; }).length,
            generalInquiries: submissions.filter(function (item) { return item.category === "general_inquiry"; }).length,
            courseInquiries: submissions.filter(function (item) { return item.category === "course_inquiry"; }).length,
            otherRequests: submissions.filter(function (item) { return item.category === "other_request"; }).length
        };
        var recentApplications = data.applications.slice().sort(function (a, b) { return new Date(b.submittedAt) - new Date(a.submittedAt); }).slice(0, 5);
        var recentActivity = data.activity.slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); }).slice(0, 5);
        var chartData = submissionChartData(data);
        var hasSubmissions = submissions.length > 0;
        pageContent.innerHTML =
            '<div class="welcome-row"><div><p class="eyebrow">SCHOOL ADMINISTRATION</p><h2>Dashboard overview</h2><p>Monitor admissions, user requests, registered accounts, and administrative activity.</p></div><button class="button button-light" type="button" data-view="settings"><i class="bx bx-cog"></i> Data connection settings</button></div>' +
            '<div class="metric-grid">' +
            metricCard("Registered users", counts.users, "bx-group", "tone-blue") +
            metricCard("Total submissions", counts.totalSubmissions, "bx-inbox", "tone-blue") +
            metricCard("New submissions", counts.newSubmissions, "bx-bell", "tone-amber") +
            metricCard("Pending submissions", counts.pendingSubmissions, "bx-time-five", "tone-purple") +
            metricCard("Contact messages", counts.contactMessages, "bx-envelope", "tone-teal") +
            metricCard("General inquiries", counts.generalInquiries, "bx-help-circle", "tone-green") +
            metricCard("Course & programme inquiries", counts.courseInquiries, "bx-book-open", "tone-blue") +
            metricCard("Other requests", counts.otherRequests, "bx-message-square-detail", "tone-rose") +
            metricCard("User requests", counts.requests, "bx-message-square-detail", "tone-purple") +
            metricCard("Admission applications", counts.admissionSubmissions, "bx-file", "tone-green") +
            metricCard("Pending requests", counts.pending, "bx-time-five", "tone-amber") +
            metricCard("Pending applications", counts.pendingApplications, "bx-hourglass", "tone-blue") +
            metricCard("Approved applications", counts.approved, "bx-check-circle", "tone-teal") +
            metricCard("Rejected applications", counts.rejected, "bx-x-circle", "tone-rose") +
            '</div>' +
            '<div class="dashboard-grid"><section class="panel chart-panel"><div class="panel-heading"><div><h3>Submission activity</h3><p>Requests and admission applications</p></div><span class="select-wrap"><select aria-label="Chart date range" id="chart-range"><option value="7"' + (state.chartRange === "7" ? " selected" : "") + '>Last 7 days</option><option value="30"' + (state.chartRange === "30" ? " selected" : "") + '>Last 30 days</option></select><i class="bx bx-chevron-down"></i></span></div>' +
            (hasSubmissions ? '<div class="chart-legend"><span><i class="legend-dot legend-requests"></i>User requests</span><span><i class="legend-dot legend-applications"></i>Applications</span></div>' + renderChart(chartData) : noResults("bx-bar-chart-alt-2", "No submission activity yet", "Submission activity will appear here when a public website form is submitted in this browser.")) + '</section>' +
            '<section class="panel activity-panel"><div class="panel-heading"><div><h3>Recent activity</h3><p>Recorded administrative actions</p></div><button class="icon-button compact" type="button" data-view="activity" aria-label="View all activity"><i class="bx bx-dots-horizontal-rounded"></i></button></div>' +
            (recentActivity.length ? '<div class="activity-list">' + recentActivity.map(activityRow).join("") + '</div><button class="panel-link" type="button" data-view="activity">View activity log <i class="bx bx-right-arrow-alt"></i></button>' : noResults("bx-history", "No administrative activity yet", "Submission and review events will appear here when they occur in this browser.")) + '</section></div>' +
            '<section class="panel table-panel"><div class="panel-heading"><div><h3>Recently submitted applications</h3><p>Review and process the latest applications</p></div><button class="button button-light button-small" type="button" data-view="admissions">View applications <i class="bx bx-right-arrow-alt"></i></button></div>' +
            (recentApplications.length ? '<div class="table-scroll"><table class="data-table"><thead><tr><th>Application</th><th>Applicant</th><th>Applying for</th><th>Submitted</th><th>Status</th><th></th></tr></thead><tbody>' + recentApplications.map(miniApplicationRow).join("") + '</tbody></table></div>' : noResults("bx-file-blank", "No admission applications received yet", "Admission submissions saved by the public form in this browser will appear here.")) + '</section>' +
            '<p class="connection-notice"><i class="bx bx-info-circle"></i> Submissions are stored only in this browser on this device. They do not sync from visitors on other devices; connect a secure backend before using this as a school-wide intake system.</p>';
    }

    function tableToolbar(options) {
        var statusOptions = options.statuses.map(function (status) {
            return '<option value="' + escapeHtml(status.value) + '"' + (options.statusValue === status.value ? " selected" : "") + ">" + escapeHtml(status.label) + "</option>";
        }).join("");
        var categoryFilter = options.categories ? '<label class="filter-select"><span class="sr-only">Filter by category</span><i class="bx bx-category-alt"></i><select data-filter="category"><option value="all">All categories</option>' + options.categories.map(function (category) {
            return '<option value="' + escapeHtml(category) + '"' + (state.filters.requestCategory === category ? " selected" : "") + ">" + escapeHtml(category) + "</option>";
        }).join("") + "</select><i class=\"bx bx-chevron-down\"></i></label>" : "";
        return '<div class="table-toolbar"><label class="table-search"><i class="bx bx-search"></i><input type="search" data-role="table-search" value="' + escapeHtml(state.search) + '" placeholder="' + escapeHtml(options.placeholder) + '" aria-label="' + escapeHtml(options.placeholder) + '"></label>' +
            categoryFilter +
            '<label class="filter-select"><span class="sr-only">Filter by status</span><i class="bx bx-filter-alt"></i><select data-filter="status">' + statusOptions + '</select><i class="bx bx-chevron-down"></i></label>' +
            (options.addButton || "") + "</div>";
    }

    function pagination(total, page, pageSize) {
        var pages = Math.max(1, Math.ceil(total / pageSize));
        var start = total ? (page - 1) * pageSize + 1 : 0;
        var end = Math.min(page * pageSize, total);
        return '<div class="table-pagination"><span>Showing <strong>' + start + "–" + end + '</strong> of <strong>' + total + '</strong></span><div><button type="button" data-action="page" data-page="' + (page - 1) + '"' + (page <= 1 ? " disabled" : "") + ' aria-label="Previous page"><i class="bx bx-chevron-left"></i></button><span>Page ' + page + " of " + pages + '</span><button type="button" data-action="page" data-page="' + (page + 1) + '"' + (page >= pages ? " disabled" : "") + ' aria-label="Next page"><i class="bx bx-chevron-right"></i></button></div></div>';
    }

    function matchSearch(record, fields, query) {
        if (!query) return true;
        var searchable = fields.map(function (field) { return record[field]; }).join(" ").toLowerCase();
        return searchable.indexOf(query.toLowerCase()) !== -1;
    }

    function noResults(icon, title, message) {
        return '<div class="empty-state"><span><i class="bx ' + icon + '"></i></span><h3>' + title + '</h3><p>' + message + "</p></div>";
    }

    function requestRow(request) {
        return '<tr><td><span class="table-id">' + escapeHtml(request.id) + '</span><small class="table-date">' + escapeHtml(formatDate(request.submittedAt)) + '</small></td>' +
            '<td><span class="person-cell"><span class="avatar avatar-small">' + escapeHtml(initials(request.name)) + '</span><span><strong>' + escapeHtml(request.name) + '</strong><small>' + escapeHtml(request.email) + '</small></span></span></td>' +
            '<td><span class="category-chip">' + escapeHtml(request.category) + '</span></td><td class="description-cell">' + escapeHtml(request.description) + '</td>' +
            '<td><label class="sr-only" for="request-status-' + escapeHtml(request.id) + '">Update status for ' + escapeHtml(request.name) + '</label><select class="status-select" id="request-status-' + escapeHtml(request.id) + '" data-action="quick-status" data-collection="requests" data-id="' + escapeHtml(request.id) + '">' + requestStatuses.map(function (status) {
                return '<option value="' + status + '"' + (request.status === status ? " selected" : "") + ">" + escapeHtml(statusLabel(status)) + "</option>";
            }).join("") + "</select></td>" +
            '<td><div class="row-actions"><button type="button" class="icon-button compact" data-action="view-record" data-collection="requests" data-id="' + escapeHtml(request.id) + '" aria-label="View request details"><i class="bx bx-show"></i></button><button type="button" class="icon-button compact" data-action="edit-request" data-id="' + escapeHtml(request.id) + '" aria-label="Edit request"><i class="bx bx-edit-alt"></i></button><button type="button" class="icon-button compact danger-icon" data-action="delete-record" data-collection="requests" data-id="' + escapeHtml(request.id) + '" aria-label="Delete request"><i class="bx bx-trash"></i></button></div></td></tr>';
    }

    function renderRequests() {
        var allRequests = service.list("requests");
        var requests = allRequests.slice().sort(function (a, b) { return new Date(b.submittedAt) - new Date(a.submittedAt); });
        requests = requests.filter(function (item) {
            return matchSearch(item, ["id", "name", "email", "phone", "category", "description"], state.search) &&
                (state.filters.requests === "all" || item.status === state.filters.requests) &&
                (state.filters.requestCategory === "all" || item.category === state.filters.requestCategory);
        });
        var pageSize = 6;
        var page = Math.min(state.pages.requests, Math.max(1, Math.ceil(requests.length / pageSize)));
        state.pages.requests = page;
        var rows = requests.slice((page - 1) * pageSize, page * pageSize).map(requestRow).join("");
        pageContent.innerHTML = sectionHeading("User Requests", "Review requests submitted through the school website.") +
            '<section class="panel data-panel">' + tableToolbar({
                placeholder: "Search by name, email or request ID",
                statusValue: state.filters.requests,
                statuses: [{ value: "all", label: "All statuses" }].concat(requestStatuses.map(function (status) { return { value: status, label: statusLabel(status) }; })),
                categories: submissionCategories.filter(function (category) { return category.value !== "admission_application"; }).map(function (category) { return category.label; }),
                addButton: ""
            }) +
            (requests.length ? '<div class="table-scroll"><table class="data-table request-table"><thead><tr><th>Request</th><th>Contact</th><th>Category</th><th>Description</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + pagination(requests.length, page, pageSize) : allRequests.length ? noResults("bx-message-square-x", "No matching requests", "Change the search or filters to see other requests.") : noResults("bx-message-square-x", "No user requests available.", "Non-admission submissions saved by the public forms in this browser will appear here.")) +
            "</section>";
    }

    function applicationRow(application) {
        var documentCount = Array.isArray(application.documents) ? application.documents.length : 0;
        return '<tr><td><span class="table-id">' + escapeHtml(application.id) + '</span><small class="table-date">' + escapeHtml(formatDate(application.submittedAt)) + '</small></td>' +
            '<td><span class="person-cell"><span class="avatar avatar-small">' + escapeHtml(initials(application.name)) + '</span><span><strong>' + escapeHtml(application.name) + '</strong><small>' + escapeHtml(application.email) + '</small></span></span></td>' +
            '<td>' + escapeHtml(application.phone || "—") + '</td><td>' + escapeHtml(application.course) + '</td><td>' + documentCount + ' files</td>' +
            '<td><label class="sr-only" for="application-status-' + escapeHtml(application.id) + '">Update status for ' + escapeHtml(application.name) + '</label><select class="status-select" id="application-status-' + escapeHtml(application.id) + '" data-action="quick-status" data-collection="applications" data-id="' + escapeHtml(application.id) + '">' + applicationStatuses.map(function (status) {
                return '<option value="' + status + '"' + (application.status === status ? " selected" : "") + ">" + escapeHtml(statusLabel(status)) + "</option>";
            }).join("") + "</select></td>" +
            '<td><div class="row-actions"><button type="button" class="button button-light button-small" data-action="view-record" data-collection="applications" data-id="' + escapeHtml(application.id) + '">Review</button><button type="button" class="icon-button compact danger-icon" data-action="delete-record" data-collection="applications" data-id="' + escapeHtml(application.id) + '" aria-label="Delete application"><i class="bx bx-trash"></i></button></div></td></tr>';
    }

    function renderAdmissions() {
        var allApplications = service.list("applications");
        var applications = allApplications.slice().sort(function (a, b) { return new Date(b.submittedAt) - new Date(a.submittedAt); });
        applications = applications.filter(function (item) {
            return matchSearch(item, ["id", "name", "email", "phone", "jambNumber", "institution", "course", "utmeScore", "olevelResults"], state.search) &&
                (state.filters.admissions === "all" || item.status === state.filters.admissions);
        });
        var pageSize = 6;
        var page = Math.min(state.pages.admissions, Math.max(1, Math.ceil(applications.length / pageSize)));
        state.pages.admissions = page;
        var rows = applications.slice((page - 1) * pageSize, page * pageSize).map(applicationRow).join("");
        var pending = service.list("applications").filter(function (item) { return item.status === "new" || item.status === "pending" || item.status === "in-progress"; }).length;
        pageContent.innerHTML = sectionHeading("Admission Applications", "Review application details and decisions submitted through the school website.", '<span class="heading-counter"><i class="bx bx-time-five"></i>' + pending + " pending review</span>") +
            '<section class="panel data-panel">' + tableToolbar({
                placeholder: "Search applicant, email or application ID",
                statusValue: state.filters.admissions,
                statuses: [{ value: "all", label: "All statuses" }].concat(applicationStatuses.map(function (status) { return { value: status, label: statusLabel(status) }; }))
            }) +
            (applications.length ? '<div class="table-scroll"><table class="data-table admissions-table"><thead><tr><th>Application</th><th>Applicant</th><th>Phone</th><th>Preferred course</th><th>Documents</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + pagination(applications.length, page, pageSize) : allApplications.length ? noResults("bx-file-blank", "No matching applications", "Change the search or status filter to see other applications.") : noResults("bx-file-blank", "No admission applications received yet.", "Admission submissions saved by the public form in this browser will appear here.")) +
            "</section>";
    }

    function userRow(user) {
        var counts = userActivityCounts(user);
        return '<tr><td><span class="person-cell"><span class="avatar avatar-small">' + escapeHtml(initials(user.name)) + '</span><span><strong>' + escapeHtml(user.name) + '</strong><small>' + escapeHtml(user.id) + '</small></span></span></td>' +
            '<td>' + escapeHtml(user.email) + '</td><td>' + escapeHtml(user.phone || "—") + '</td><td>' + escapeHtml(formatDate(user.registeredAt)) + '</td>' +
            '<td><span class="submission-count"><i class="bx bx-message-square-detail"></i>' + counts.requests + '</span><span class="submission-count"><i class="bx bx-file"></i>' + counts.applications + '</span></td>' +
            '<td>' + statusBadge(user.status) + '</td><td><div class="row-actions"><button type="button" class="button button-light button-small" data-action="view-record" data-collection="users" data-id="' + escapeHtml(user.id) + '">View</button><button type="button" class="icon-button compact" data-action="toggle-user-status" data-id="' + escapeHtml(user.id) + '" aria-label="' + (user.status === "active" ? "Suspend" : "Activate") + " " + escapeHtml(user.name) + '"><i class="bx ' + (user.status === "active" ? "bx-user-x" : "bx-user-check") + '"></i></button></div></td></tr>';
    }

    function userActivityCounts(user) {
        var email = String(user.email || "").toLowerCase();
        return {
            requests: service.list("requests").filter(function (item) { return String(item.email || "").toLowerCase() === email; }).length,
            applications: service.list("applications").filter(function (item) { return String(item.email || "").toLowerCase() === email; }).length
        };
    }

    function renderUsers() {
        var allUsers = service.list("users");
        var users = allUsers.slice().sort(function (a, b) { return new Date(b.registeredAt) - new Date(a.registeredAt); });
        users = users.filter(function (item) {
            return matchSearch(item, ["id", "name", "email", "phone"], state.search) &&
                (state.filters.users === "all" || item.status === state.filters.users);
        });
        var pageSize = 6;
        var page = Math.min(state.pages.users, Math.max(1, Math.ceil(users.length / pageSize)));
        state.pages.users = page;
        var rows = users.slice((page - 1) * pageSize, page * pageSize).map(userRow).join("");
        pageContent.innerHTML = sectionHeading("User Management", "Review accounts registered through the school website.", '<span class="heading-counter"><i class="bx bx-group"></i>' + service.list("users").filter(function (item) { return item.status === "active"; }).length + " active accounts</span>") +
            '<section class="panel data-panel">' + tableToolbar({
                placeholder: "Search name, email or user ID",
                statusValue: state.filters.users,
                statuses: [{ value: "all", label: "All accounts" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }]
            }) +
            (users.length ? '<div class="table-scroll"><table class="data-table users-table"><thead><tr><th>User</th><th>Email</th><th>Phone</th><th>Registered</th><th>Activity</th><th>Account status</th><th>Actions</th></tr></thead><tbody>' + rows + '</tbody></table></div>' + pagination(users.length, page, pageSize) : allUsers.length ? noResults("bx-user-x", "No matching users", "Change the search or account status filter to see other users.") : noResults("bx-user-x", "No registered users yet.", "No user-registration form is present on the public website.")) +
            "</section>";
    }

    function submissionCategoryLabel(category) {
        var item = submissionCategories.find(function (entry) { return entry.value === category; });
        return item ? item.label : "Other Requests";
    }

    function humanizeField(value) {
        return String(value || "").replace(/_/g, " ").replace(/\b\w/g, function (character) {
            return character.toUpperCase();
        });
    }

    function submissionRow(item) {
        var statuses = submissionStatuses.map(function (status) {
            return '<option value="' + status + '"' + (item.status === status ? " selected" : "") + ">" + escapeHtml(statusLabel(status)) + "</option>";
        }).join("");
        var source = String(item.sourcePage || "").split(/[\\/]/).pop() || "Website";
        return '<tr class="' + (item.status === "new" ? "submission-new" : "") + '">' +
            '<td><span class="table-id">' + escapeHtml(item.id) + '</span><small class="table-date">' + escapeHtml(formatDate(item.submittedAt, true)) + "</small></td>" +
            '<td><span class="person-cell"><span class="avatar avatar-small">' + escapeHtml(initials(item.name)) + '</span><span><strong>' + escapeHtml(item.name) + '</strong><small>' + escapeHtml(item.email) + "</small></span></span></td>" +
            '<td><span class="category-chip">' + escapeHtml(submissionCategoryLabel(item.category)) + "</span></td>" +
            "<td>" + escapeHtml(source) + '<small class="table-date">' + escapeHtml(item.subject || "—") + "</small></td>" +
            '<td><label class="sr-only" for="submission-status-' + escapeHtml(item.id) + '">Update status for ' + escapeHtml(item.name) + '</label><select class="status-select" id="submission-status-' + escapeHtml(item.id) + '" data-action="submission-status" data-id="' + escapeHtml(item.id) + '">' + statuses + "</select></td>" +
            '<td><div class="row-actions"><button type="button" class="icon-button compact" data-action="view-submission" data-id="' + escapeHtml(item.id) + '" aria-label="View complete submission details"><i class="bx bx-show"></i></button><button type="button" class="icon-button compact danger-icon" data-action="delete-record" data-collection="submissions" data-id="' + escapeHtml(item.id) + '" aria-label="Delete submission"><i class="bx bx-trash"></i></button></div></td></tr>';
    }

    function renderSubmissions() {
        var all = service.list("submissions");
        var submissions = all.filter(function (item) {
            var searchable = [
                item.id, item.name, item.email, item.phone, item.category, item.sourcePage,
                item.subject, item.message, JSON.stringify(item.fields || {})
            ].join(" ").toLowerCase();
            return (!state.search || searchable.indexOf(state.search.toLowerCase()) !== -1) &&
                (state.filters.submissionCategory === "all" || item.category === state.filters.submissionCategory) &&
                (state.filters.submissionStatus === "all" || item.status === state.filters.submissionStatus);
        });
        submissions.sort(function (a, b) {
            var difference = new Date(b.submittedAt) - new Date(a.submittedAt);
            return state.submissionSort === "oldest" ? -difference : difference;
        });
        var pageSize = 8;
        var page = Math.min(state.pages.submissions, Math.max(1, Math.ceil(submissions.length / pageSize)));
        state.pages.submissions = page;
        var rows = submissions.slice((page - 1) * pageSize, page * pageSize).map(submissionRow).join("");
        var categoryOptions = submissionCategories.map(function (category) {
            return '<option value="' + category.value + '"' + (state.filters.submissionCategory === category.value ? " selected" : "") + ">" + category.label + "</option>";
        }).join("");
        var statusOptions = [{ value: "all", label: "All statuses" }].concat(submissionStatuses.map(function (status) {
            return { value: status, label: statusLabel(status) };
        })).map(function (status) {
            return '<option value="' + status.value + '"' + (state.filters.submissionStatus === status.value ? " selected" : "") + ">" + status.label + "</option>";
        }).join("");
        var toolbar = '<div class="table-toolbar"><label class="table-search"><i class="bx bx-search"></i><input type="search" data-role="table-search" value="' + escapeHtml(state.search) + '" placeholder="Search name, email, ID or message" aria-label="Search all submissions"></label>' +
            '<label class="filter-select"><span class="sr-only">Filter submissions by category</span><i class="bx bx-category-alt"></i><select data-filter="submission-category"><option value="all">All categories</option>' + categoryOptions + '</select><i class="bx bx-chevron-down"></i></label>' +
            '<label class="filter-select"><span class="sr-only">Filter submissions by status</span><i class="bx bx-filter-alt"></i><select data-filter="submission-status">' + statusOptions + '</select><i class="bx bx-chevron-down"></i></label>' +
            '<label class="filter-select"><span class="sr-only">Sort submissions</span><i class="bx bx-sort"></i><select data-filter="submission-sort"><option value="newest"' + (state.submissionSort === "newest" ? " selected" : "") + '>Newest first</option><option value="oldest"' + (state.submissionSort === "oldest" ? " selected" : "") + '>Oldest first</option></select><i class="bx bx-chevron-down"></i></label></div>';
        pageContent.innerHTML = sectionHeading("All Submissions", "Review every admission application, contact message, inquiry, and website request in one place.", '<span class="heading-counter"><i class="bx bx-inbox"></i>' + all.length + " total</span>") +
            '<section class="panel data-panel">' + toolbar +
            (submissions.length ? '<div class="table-scroll"><table class="data-table submission-table"><thead><tr><th>Submission / Date</th><th>Submitter</th><th>Category</th><th>Source / Subject</th><th>Status</th><th>Actions</th></tr></thead><tbody>' + rows + "</tbody></table></div>" + pagination(submissions.length, page, pageSize) :
                all.length ? noResults("bx-search-alt", "No matching submissions", "Change the search or filters to find other submissions.") :
                    noResults("bx-inbox", "No submissions have been received yet.", "Website form submissions saved in this browser will appear here.")) +
            '</section><p class="connection-notice"><i class="bx bx-info-circle"></i> This submission list is stored only in this browser. It is not shared with visitors or administrators using other devices.</p>';
    }

    function notificationRow(notification) {
        var icon = { request: "bx-message-square-detail", application: "bx-file", user: "bx-user-plus", status: "bx-check-circle" }[notification.type] || "bx-bell";
        return '<button class="notification-row' + (notification.read ? "" : " unread") + '" type="button" data-action="open-notification" data-id="' + escapeHtml(notification.id) + '"><span class="notification-icon notif-' + escapeHtml(notification.type) + '"><i class="bx ' + icon + '"></i></span><span><strong>' + escapeHtml(notification.title) + '</strong><small>' + escapeHtml(notification.description) + '</small><time>' + escapeHtml(formatDate(notification.createdAt, true)) + "</time></span>" + (notification.read ? "" : '<i class="unread-dot"></i>') + "</button>";
    }

    function renderActivity() {
        var data = service.snapshot();
        var notifications = data.notifications.slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
        var activity = data.activity.slice().sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
        var query = state.search.toLowerCase();
        if (query) {
            notifications = notifications.filter(function (item) { return (item.title + item.description + item.type).toLowerCase().indexOf(query) !== -1; });
            activity = activity.filter(function (item) { return (item.actor + item.action + item.detail).toLowerCase().indexOf(query) !== -1; });
        }
        var filter = state.filters.activity;
        if (filter !== "all") {
            notifications = notifications.filter(function (item) { return filter === "unread" ? !item.read : item.type === filter; });
        }
        var pageSize = 6;
        var page = Math.min(state.pages.activity, Math.max(1, Math.ceil(activity.length / pageSize)));
        state.pages.activity = page;
        var markReadButton = data.notifications.length && service.connectionStatus() === "connected" ? '<button class="button button-light" type="button" data-action="mark-all-read"><i class="bx bx-check-double"></i> Mark all read</button>' : "";
        pageContent.innerHTML = sectionHeading("Activity & Alerts", "Review submission notifications and browser-local administrative activity.", markReadButton) +
            '<div class="activity-page-grid"><section class="panel notification-list-panel"><div class="panel-heading"><div><h3>Notifications</h3><p>Updates from across your workspace</p></div><span class="count-pill">' + notifications.filter(function (item) { return !item.read; }).length + " new</span></div>" +
            '<div class="activity-filter"><label class="filter-select"><span class="sr-only">Filter notifications</span><i class="bx bx-filter-alt"></i><select data-filter="activity"><option value="all"' + (filter === "all" ? " selected" : "") + '>All notifications</option><option value="unread"' + (filter === "unread" ? " selected" : "") + '>Unread only</option><option value="request"' + (filter === "request" ? " selected" : "") + '>User requests</option><option value="application"' + (filter === "application" ? " selected" : "") + '>Admissions</option><option value="user"' + (filter === "user" ? " selected" : "") + '>Registrations</option><option value="status"' + (filter === "status" ? " selected" : "") + '>Status changes</option></select><i class="bx bx-chevron-down"></i></label></div>' +
            (data.notifications.length ? notifications.length ? '<div class="notification-list">' + notifications.map(notificationRow).join("") + "</div>" : noResults("bx-bell-off", "No matching notifications", "Change the notification filter to see other updates.") : noResults("bx-bell-off", "Your notifications will appear here.", "New website submissions saved in this browser will appear here.")) +
            '</section><section class="panel log-panel"><div class="panel-heading"><div><h3>Administrative activity</h3><p>A record of actions in this workspace</p></div><span class="count-pill">' + activity.length + " events</span></div>" +
            (activity.length ? '<div class="activity-list activity-log-list">' + activity.slice((page - 1) * pageSize, page * pageSize).map(activityRow).join("") + "</div>" + pagination(activity.length, page, pageSize) : noResults("bx-history", "No administrative activity recorded yet.", "Status and note changes will be recorded here when they occur.")) +
            "</section></div>";
    }

    function renderSettings() {
        var status = service.connectionStatus();
        var label = status === "connected" ? "Ready on this device" : status === "loading" ? "Opening local storage" : status === "error" ? "Storage error" : "Unavailable";
        var statusClass = status === "connected" ? "connected" : status === "error" ? "error" : "disconnected";
        var errorMessage = state.apiError ? '<p class="settings-error" role="alert">' + escapeHtml(state.apiError) + "</p>" : "";
        pageContent.innerHTML = sectionHeading("Settings", "Review browser-local submission storage and production requirements.") +
            '<div class="settings-grid"><section class="panel settings-card"><div class="settings-card-heading"><span class="settings-icon"><i class="bx bx-hdd"></i></span><div><h3>Local submission storage</h3><p>Shared submission store for public forms</p></div><span class="connection-badge connection-badge-' + statusClass + '">' + label + "</span></div>" +
            '<p class="settings-copy">The public contact and admission forms write to one IndexedDB store in this browser. Records and uploaded documents are available to this Admin Panel when opened in the same browser profile.</p>' + errorMessage +
            '<h4>Important storage limitation</h4><p class="settings-copy settings-warning">Browser storage is not a server. It does not send records from visitors’ devices to the school, sync across devices, or provide a secure production intake system. Clearing this browser’s site data permanently deletes these records.</p>' +
            '<ul class="settings-list"><li>All website forms use <code>SubmissionStore</code> from <code>submission-store.js</code>.</li><li>Admission documents are stored as local browser files alongside their submission metadata.</li><li>Connect an authenticated backend before collecting real student or family information across the public internet.</li></ul>' +
            '<button class="button button-light" type="button" data-action="refresh"><i class="bx bx-refresh"></i> Refresh submissions</button></section>' +
            '<section class="panel settings-card"><div class="settings-card-heading"><span class="settings-icon settings-icon-amber"><i class="bx bx-shield-quarter"></i></span><div><h3>Production security</h3><p>Required before deployment</p></div></div>' +
            '<p class="settings-copy">This static frontend does not authenticate administrators or protect locally stored records. Anyone with access to this browser profile can access this data.</p>' +
            '<ul class="settings-list"><li>Use server-side administrator authentication and role-based authorization for a shared school system.</li><li>Validate and audit status changes, edits, and deletions in the backend.</li><li>Store and serve student documents through authorized, expiring links rather than browser storage.</li></ul></section>' +
            '<section class="panel settings-card"><div class="settings-card-heading"><span class="settings-icon settings-icon-purple"><i class="bx bx-palette"></i></span><div><h3>Display preferences</h3><p>Appearance for this session</p></div></div>' +
            '<p class="settings-copy">Theme changes affect only this interface. They do not save or change school records.</p><button class="button button-light" type="button" data-action="toggle-theme"><i class="bx ' + (document.body.classList.contains("dark-mode") ? "bx-sun" : "bx-moon") + '"></i> Switch to ' + (document.body.classList.contains("dark-mode") ? "light" : "dark") + " mode</button></section></div>";
    }

    function renderCurrentView() {
        updateHeader();
        if (state.view === "overview") renderOverview();
        else if (state.view === "submissions") renderSubmissions();
        else if (state.view === "requests") renderRequests();
        else if (state.view === "admissions") renderAdmissions();
        else if (state.view === "users") renderUsers();
        else if (state.view === "activity") renderActivity();
        else renderSettings();
    }

    function switchView(view) {
        if (!viewTitles[view]) return;
        state.view = view;
        state.search = "";
        state.pages[view] = 1;
        document.getElementById("global-search-input").value = "";
        document.getElementById("global-search-results").hidden = true;
        document.querySelector(".global-search").classList.remove("search-open");
        closePopovers();
        closeSidebar();
        renderCurrentView();
        window.scrollTo({ top: 0, behavior: "smooth" });
    }

    function openModal(title, content, options) {
        options = options || {};
        modalRoot.innerHTML = '<div class="modal-backdrop"><section class="modal-card' + (options.wide ? " modal-wide" : "") + '" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><header class="modal-header"><div><p class="eyebrow">HIGHERGROUND ADMIN</p><h2 id="modal-title">' + escapeHtml(title) + '</h2></div><button class="icon-button" type="button" data-action="close-modal" aria-label="Close dialog"><i class="bx bx-x"></i></button></header><div class="modal-body">' + content + "</div>" + (options.footer ? '<footer class="modal-footer">' + options.footer + "</footer>" : "") + "</section></div>";
        document.body.classList.add("modal-open");
        var card = modalRoot.querySelector(".modal-card");
        card.focus();
    }

    function closeModal() {
        modalRoot.innerHTML = "";
        document.body.classList.remove("modal-open");
        state.pendingDelete = null;
    }

    function detailsGrid(fields) {
        return '<div class="detail-grid">' + fields.map(function (field) {
            return '<div class="detail-item' + (field.wide ? " detail-wide" : "") + '"><span>' + escapeHtml(field.label) + '</span><strong>' + (field.html ? field.value : escapeHtml(field.value || "—")) + "</strong></div>";
        }).join("") + "</div>";
    }

    function showRequest(request, edit) {
        if (edit) {
            var form = '<form id="edit-request-form" data-id="' + escapeHtml(request.id) + '"><div class="form-grid">' +
                '<label>Full name<input name="name" required value="' + escapeHtml(request.name) + '"></label>' +
                '<label>Email address<input name="email" type="email" required value="' + escapeHtml(request.email) + '"></label>' +
                '<label>Phone number<input name="phone" type="tel" value="' + escapeHtml(request.phone) + '"></label>' +
                '<label>Category<select name="category">' + submissionCategories.filter(function (category) { return category.value !== "admission_application"; }).map(function (category) {
                    return '<option value="' + category.value + '">' + escapeHtml(category.label) + "</option>";
                }).join("") + '</select></label>' +
                '<label>Status<select name="status">' + requestStatuses.map(function (status) { return '<option value="' + status + '"' + (request.status === status ? " selected" : "") + ">" + escapeHtml(statusLabel(status)) + "</option>"; }).join("") + '</select></label>' +
                '<label class="form-wide">Description<textarea name="description" rows="4" required>' + escapeHtml(request.description) + "</textarea></label></div>" +
                '<div class="form-actions"><button class="button button-light" type="button" data-action="close-modal">Cancel</button><button class="button button-primary" type="submit"><i class="bx bx-save"></i> Save changes</button></div></form>';
            openModal("Edit request · " + request.id, form, { wide: true });
            var requestCategory = submissionCategories.find(function (category) { return category.label === request.category; });
            modalRoot.querySelector('[name="category"]').value = requestCategory ? requestCategory.value : "other_request";
            return;
        }
        var content = '<div class="record-summary"><span class="avatar">' + escapeHtml(initials(request.name)) + '</span><div><h3>' + escapeHtml(request.name) + '</h3><p>' + escapeHtml(request.id) + " · " + escapeHtml(formatDate(request.submittedAt, true)) + "</p></div>" + statusBadge(request.status) + "</div>" +
            detailsGrid([
                { label: "Email address", value: request.email },
                { label: "Phone number", value: request.phone || "Not provided" },
                { label: "Request category", value: request.category },
                { label: "Submitted", value: formatDate(request.submittedAt, true) },
                { label: "Request description", value: request.description, wide: true }
            ]);
        openModal("Request details", content, { footer: '<button class="button button-light" type="button" data-action="edit-request" data-id="' + escapeHtml(request.id) + '"><i class="bx bx-edit-alt"></i> Edit request</button><button class="button button-primary" type="button" data-action="close-modal">Done</button>' });
    }

    function showSubmission(submission) {
        var fields = Object.keys(submission.fields || {}).map(function (key) {
            return { label: humanizeField(key), value: submission.fields[key], wide: String(submission.fields[key] || "").length > 90 };
        });
        var documents = (submission.documents || []).map(function (file) {
            var size = file.size < 1024 * 1024 ? Math.max(1, Math.round(file.size / 1024)) + " KB" : (file.size / (1024 * 1024)).toFixed(1) + " MB";
            return '<div class="document-card"><span class="document-icon"><i class="bx bx-file"></i></span><span class="document-copy"><strong>' + escapeHtml(file.name) + '</strong><small>' + escapeHtml(file.type) + " · " + size + '</small></span><button class="button button-light button-small" type="button" data-action="download-submission-document" data-key="' + escapeHtml(file.key) + '" data-name="' + escapeHtml(file.name) + '"><i class="bx bx-download"></i> Download</button></div>';
        }).join("");
        var notes = (submission.notes || []).map(function (note) {
            return '<li><p>' + escapeHtml(note.text) + '</p><time>' + escapeHtml(formatDate(note.createdAt, true)) + "</time></li>";
        }).join("");
        var history = (submission.history || []).slice().reverse().map(function (entry) {
            return '<li><strong>' + escapeHtml(entry.action) + '</strong><span>' + escapeHtml([entry.actor, entry.status ? statusLabel(entry.status) : "", entry.detail || ""].filter(Boolean).join(" · ")) + '</span><time>' + escapeHtml(formatDate(entry.createdAt, true)) + "</time></li>";
        }).join("");
        var statusOptions = submissionStatuses.map(function (status) {
            return '<option value="' + status + '"' + (submission.status === status ? " selected" : "") + ">" + escapeHtml(statusLabel(status)) + "</option>";
        }).join("");
        var source = String(submission.sourcePage || "").split(/[\\/]/).pop() || "Website";
        var content = '<div class="record-summary"><span class="avatar">' + escapeHtml(initials(submission.name)) + '</span><div><h3>' + escapeHtml(submission.name) + '</h3><p>' + escapeHtml(submission.id) + " · " + escapeHtml(formatDate(submission.submittedAt, true)) + "</p></div>" + statusBadge(submission.status) + "</div>" +
            '<h3 class="modal-section-title">Submission details</h3>' + detailsGrid([
                { label: "Email address", value: submission.email },
                { label: "Phone number", value: submission.phone || "Not provided" },
                { label: "Category", value: submissionCategoryLabel(submission.category) },
                { label: "Source form / page", value: submission.formId + " · " + source },
                { label: "Subject / application type", value: submission.subject },
                { label: "Submitted", value: formatDate(submission.submittedAt, true) },
                { label: "Message", value: submission.message, wide: true }
            ]) +
            (fields.length ? '<h3 class="modal-section-title">Complete submitted information</h3>' + detailsGrid(fields) : "") +
            '<h3 class="modal-section-title">Uploaded documents <span class="count-pill">' + (submission.documents || []).length + " files</span></h3>" +
            (documents ? '<div class="document-list">' + documents + "</div>" : '<p class="subtle-copy">No documents were attached to this submission.</p>') +
            '<div class="submission-admin-row"><label for="submission-detail-status">Status</label><select class="status-select" id="submission-detail-status" data-action="submission-status" data-id="' + escapeHtml(submission.id) + '">' + statusOptions + "</select></div>" +
            '<h3 class="modal-section-title">Administrative notes</h3>' +
            (notes ? '<ul class="submission-notes">' + notes + "</ul>" : '<p class="subtle-copy">No administrative notes yet.</p>') +
            '<form id="submission-note-form" data-id="' + escapeHtml(submission.id) + '" class="notes-form"><label for="submission-note">Add a note</label><textarea id="submission-note" name="note" rows="3" required placeholder="Add an internal review note..."></textarea><button class="button button-light button-small" type="submit"><i class="bx bx-save"></i> Save note</button></form>' +
            '<h3 class="modal-section-title">Submission history</h3>' +
            (history ? '<ol class="submission-history">' + history + "</ol>" : '<p class="subtle-copy">No history is available.</p>');
        openModal("Submission details", content, {
            wide: true,
            footer: '<button class="button button-danger-outline" type="button" data-action="delete-record" data-collection="submissions" data-id="' + escapeHtml(submission.id) + '"><i class="bx bx-trash"></i> Delete</button><button class="button button-primary" type="button" data-action="close-modal">Done</button>'
        });
    }

    function showApplication(application) {
        var documents = Array.isArray(application.documents) ? application.documents : [];
        var docs = documents.length ? '<div class="document-list">' + documents.map(function (file) {
            var fileUrl = safeDocumentUrl(file.url);
            var fileAction = file.key
                ? '<button class="button button-light button-small" type="button" data-action="download-submission-document" data-key="' + escapeHtml(file.key) + '" data-name="' + escapeHtml(file.name) + '"><i class="bx bx-download"></i> Download</button>'
                : fileUrl ? '<a class="button button-light button-small" href="' + escapeHtml(fileUrl) + '" target="_blank" rel="noopener noreferrer"><i class="bx bx-link-external"></i> Open file</a>' : '<span class="document-unavailable">File link unavailable</span>';
            return '<div class="document-card"><span class="document-icon"><i class="bx bx-file"></i></span><span class="document-copy"><strong>' + escapeHtml(file.name) + '</strong><small>' + escapeHtml([file.type, file.size].filter(Boolean).join(" · ") || "Uploaded file") + '</small></span>' + fileAction + "</div>";
        }).join("") + "</div>" : '<p class="subtle-copy">No documents were attached to this application.</p>';
        var content = '<div class="record-summary"><span class="avatar">' + escapeHtml(initials(application.name)) + '</span><div><h3>' + escapeHtml(application.name) + '</h3><p>' + escapeHtml(application.id) + " · Submitted " + escapeHtml(formatDate(application.submittedAt, true)) + "</p></div>" + statusBadge(application.status) + "</div>" +
            '<h3 class="modal-section-title">Applicant information</h3>' + detailsGrid([
                { label: "Email address", value: application.email },
                { label: "Phone number", value: application.phone },
                { label: "JAMB registration number", value: application.jambNumber },
                { label: "Institution", value: application.institution },
                { label: "Preferred course / class", value: application.course },
                { label: "UTME score", value: application.utmeScore },
                { label: "O’Level / previous results", value: application.olevelResults, wide: true }
            ]) +
            '<h3 class="modal-section-title">Uploaded documents <span class="count-pill">' + documents.length + " files</span></h3>" + docs +
            '<form id="application-note-form" data-id="' + escapeHtml(application.id) + '" class="notes-form"><label for="application-note">Administrative notes</label><textarea id="application-note" name="notes" rows="3" placeholder="Add a note for the admissions team...">' + escapeHtml(application.notes || "") + '</textarea><button class="button button-light button-small" type="submit"><i class="bx bx-save"></i> Save note</button></form>';
        var footer = '<button class="button button-danger-outline" type="button" data-action="set-application-status" data-status="rejected" data-id="' + escapeHtml(application.id) + '"><i class="bx bx-x"></i> Reject</button><button class="button button-light" type="button" data-action="set-application-status" data-status="in-progress" data-id="' + escapeHtml(application.id) + '"><i class="bx bx-time-five"></i> Under review</button><button class="button button-primary" type="button" data-action="set-application-status" data-status="approved" data-id="' + escapeHtml(application.id) + '"><i class="bx bx-check"></i> Approve application</button>';
        openModal("Application review", content, { wide: true, footer: footer });
    }

    function showUser(user) {
        var counts = userActivityCounts(user);
        var content = '<div class="record-summary"><span class="avatar">' + escapeHtml(initials(user.name)) + '</span><div><h3>' + escapeHtml(user.name) + '</h3><p>' + escapeHtml(user.id) + " · Joined " + escapeHtml(formatDate(user.registeredAt)) + "</p></div>" + statusBadge(user.status) + "</div>" +
            detailsGrid([
                { label: "Email address", value: user.email },
                { label: "Phone number", value: user.phone },
                { label: "Registration date", value: formatDate(user.registeredAt) },
                { label: "Account status", value: statusLabel(user.status) },
                { label: "User requests", value: String(counts.requests) },
                { label: "Admission submissions", value: String(counts.applications) }
            ]);
        var action = user.status === "active" ? "suspend" : "activate";
        openModal("User account", content, { footer: '<button class="button ' + (action === "suspend" ? "button-danger-outline" : "button-primary") + '" type="button" data-action="toggle-user-status" data-id="' + escapeHtml(user.id) + '"><i class="bx ' + (action === "suspend" ? "bx-user-x" : "bx-user-check") + '"></i> ' + (action === "suspend" ? "Suspend account" : "Activate account") + '</button><button class="button button-light" type="button" data-action="close-modal">Close</button>' });
    }

    function viewRecord(collection, id) {
        var record = recordById(collection, id);
        if (!record) {
            notify("That record is no longer available.", "error");
            return;
        }
        if (collection === "submissions") showSubmission(record);
        else if (collection === "requests") showRequest(record, false);
        else if (collection === "applications") showApplication(record);
        else if (collection === "users") showUser(record);
    }

    function safeDocumentUrl(value) {
        if (!value) return "";
        try {
            var url = new URL(value, window.location.href);
            return url.protocol === "https:" || url.protocol === "http:" ? url.href : "";
        } catch (error) {
            return "";
        }
    }

    function confirmDelete(collection, id) {
        var record = recordById(collection, id);
        if (!record) return;
        state.pendingDelete = { collection: collection, id: id };
        var name = record.name || record.id;
        var type = collection === "submissions" ? "submission" : collection === "requests" ? "request" : "application";
        openModal("Delete " + type + "?", '<div class="confirm-content"><span class="confirm-icon"><i class="bx bx-trash"></i></span><h3>This can’t be undone</h3><p>The record for <strong>' + escapeHtml(name) + '</strong> will be deleted from this browser.</p></div>', { footer: '<button class="button button-light" type="button" data-action="close-modal">Cancel</button><button class="button button-danger" type="button" data-action="confirm-delete"><i class="bx bx-trash"></i> Delete record</button>' });
    }

    function togglePopover(id, button) {
        var popover = document.getElementById(id);
        var willOpen = popover.hidden;
        closePopovers();
        popover.hidden = !willOpen;
        if (button) button.setAttribute("aria-expanded", String(willOpen));
    }

    function closePopovers() {
        ["notification-popover"].forEach(function (id) {
            var popover = document.getElementById(id);
            if (popover) popover.hidden = true;
        });
        document.querySelectorAll('[data-action="toggle-notifications"]').forEach(function (button) {
            button.setAttribute("aria-expanded", "false");
        });
    }

    function renderNotificationPopover() {
        var notifications = service.list("notifications").sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); }).slice(0, 5);
        var target = document.getElementById("notification-popover");
        target.innerHTML = '<div class="popover-heading"><div><strong>Notifications</strong><small>' + notifications.filter(function (item) { return !item.read; }).length + " unread</small></div>" + (notifications.length ? '<button type="button" class="text-action" data-action="mark-all-read">Mark all read</button>' : "") + "</div>" +
            (notifications.length ? '<div class="popover-notifications">' + notifications.map(notificationRow).join("") + '</div><button class="popover-footer" type="button" data-view="activity">View all activity <i class="bx bx-right-arrow-alt"></i></button>' : noResults("bx-bell-off", "Your notifications will appear here.", "New website submissions saved in this browser will appear here."));
    }

    function openGlobalSearch(query) {
        var target = document.getElementById("global-search-results");
        var cleanQuery = query.trim().toLowerCase();
        if (!cleanQuery) {
            target.hidden = true;
            return;
        }
        var collections = [
            { name: "submissions", label: "Submission", fields: ["id", "name", "email", "category", "subject", "message"] },
            { name: "requests", label: "Request", fields: ["id", "name", "email", "category", "description"] },
            { name: "applications", label: "Application", fields: ["id", "name", "email", "course", "jambNumber"] },
            { name: "users", label: "User", fields: ["id", "name", "email"] }
        ];
        var matches = [];
        collections.forEach(function (collection) {
            service.list(collection.name).forEach(function (record) {
                if (matchSearch(record, collection.fields, cleanQuery)) matches.push({ collection: collection.name, label: collection.label, record: record });
            });
        });
        var viewForCollection = { submissions: "submissions", requests: "requests", applications: "admissions", users: "users" };
        target.innerHTML = '<div class="search-results-heading">SEARCH RESULTS <span>' + matches.length + "</span></div>" +
            (matches.length ? matches.slice(0, 7).map(function (match) {
                return '<button type="button" class="search-result" data-action="open-search-result" data-view="' + viewForCollection[match.collection] + '" data-collection="' + match.collection + '" data-id="' + escapeHtml(match.record.id) + '"><span class="search-result-icon"><i class="bx ' + (match.collection === "requests" ? "bx-message-square-detail" : match.collection === "applications" ? "bx-file" : match.collection === "submissions" ? "bx-inbox" : "bx-user") + '"></i></span><span><strong>' + escapeHtml(match.record.name) + '</strong><small>' + escapeHtml(match.label + " · " + match.record.id) + '</small></span><i class="bx bx-right-arrow-alt"></i></button>';
            }).join("") : '<p class="search-empty">No matches found. Try a name, email, or ID.</p>') +
            '<div class="search-hint"><i class="bx bx-command"></i> Search submissions, requests, applications, and users</div>';
        target.hidden = false;
    }

    function showApiError(error) {
        state.apiError = error && error.message ? error.message : "The local submission action could not be completed.";
        console.error("Local submission action failed.", error);
        updateHeader();
        if (state.view === "settings") renderSettings();
        notify("The action could not be confirmed. " + state.apiError, "error");
    }

    function completeMutation(promise, successMessage, onSuccess) {
        return promise.then(function () {
            state.apiError = "";
            if (onSuccess) onSuccess();
            else renderCurrentView();
            if (successMessage) notify(successMessage);
        }).catch(showApiError);
    }

    function markAllRead() {
        return completeMutation(service.markNotificationsRead(), "Notifications marked as read.");
    }

    function handleAction(button) {
        var action = button.dataset.action;
        var id = button.dataset.id;
        var collection = button.dataset.collection;
        if (action === "close-modal") { closeModal(); return; }
        if (action === "toggle-notifications") {
            renderNotificationPopover();
            togglePopover("notification-popover", button);
            return;
        }
        if (action === "toggle-search") {
            var search = document.querySelector(".global-search");
            search.classList.toggle("search-open");
            if (search.classList.contains("search-open")) document.getElementById("global-search-input").focus();
            return;
        }
        if (action === "toggle-theme") {
            document.body.classList.toggle("dark-mode");
            var dark = document.body.classList.contains("dark-mode");
            document.getElementById("theme-icon").className = dark ? "bx bx-sun" : "bx bx-moon";
            if (state.view === "settings") renderSettings();
            return;
        }
        if (action === "refresh") {
            var refresh = button;
            refresh.classList.add("is-spinning");
            refresh.disabled = true;
            pageContent.classList.add("is-loading");
            service.refresh().then(function (connected) {
                pageContent.classList.remove("is-loading");
                refresh.classList.remove("is-spinning");
                refresh.disabled = false;
                if (!connected) {
                    state.apiError = "Local submission storage is unavailable.";
                    renderCurrentView();
                    notify(state.apiError, "error");
                    return;
                }
                state.apiError = "";
                renderCurrentView();
                notify("Submissions refreshed.");
            }).catch(function (error) {
                pageContent.classList.remove("is-loading");
                refresh.classList.remove("is-spinning");
                refresh.disabled = false;
                showApiError(error);
            });
            return;
        }
        if (action === "view-record") { viewRecord(collection, id); return; }
        if (action === "view-submission") {
            var submission = recordById("submissions", id);
            if (submission) showSubmission(submission);
            return;
        }
        if (action === "download-submission-document") {
            service.readDocument(button.dataset.key).then(function (file) {
                var url = URL.createObjectURL(file);
                var link = document.createElement("a");
                link.href = url;
                link.download = button.dataset.name || "submission-document";
                document.body.appendChild(link);
                link.click();
                link.remove();
                window.setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
            }).catch(showApiError);
            return;
        }
        if (action === "edit-request") {
            var requestRecord = recordById("requests", id);
            if (requestRecord) showRequest(requestRecord, true);
            return;
        }
        if (action === "delete-record") { confirmDelete(collection, id); return; }
        if (action === "confirm-delete" && state.pendingDelete) {
            var pending = state.pendingDelete;
            button.disabled = true;
            completeMutation(service.remove(pending.collection, pending.id), "Submission deleted from this browser.", function () {
                closeModal();
                renderCurrentView();
            }).then(function () {
                if (button.isConnected) button.disabled = false;
            });
            return;
        }
        if (action === "set-application-status") {
            button.disabled = true;
            updateStatus("applications", id, button.dataset.status).then(function () {
                var updatedApplication = recordById("applications", id);
                if (updatedApplication) showApplication(updatedApplication);
            }).catch(showApiError).then(function () {
                if (button.isConnected) button.disabled = false;
            });
            return;
        }
        if (action === "toggle-user-status") {
            var user = recordById("users", id);
            if (!user) return;
            var nextStatus = user.status === "active" ? "suspended" : "active";
            button.disabled = true;
            completeMutation(service.update("users", id, { status: nextStatus }), "Account status updated.", function () {
                closeModal();
                renderCurrentView();
            }).then(function () {
                if (button.isConnected) button.disabled = false;
            });
            return;
        }
        if (action === "open-notification") {
            var notification = recordById("notifications", id);
            if (!notification) return;
            completeMutation(service.update("notifications", id, { read: true }), "", function () {
                closePopovers();
                switchView(notification.target);
                if (notification.target !== "activity") viewRecord(notification.target === "admissions" ? "applications" : notification.target, notification.recordId);
                else renderCurrentView();
            });
            return;
        }
        if (action === "mark-all-read") { markAllRead(); closePopovers(); return; }
        if (action === "page") {
            var page = Number(button.dataset.page);
            state.pages[state.view] = page;
            renderCurrentView();
            return;
        }
        if (action === "open-search-result") {
            var resultCollection = button.dataset.collection;
            var resultId = id;
            var resultView = button.dataset.view;
            document.getElementById("global-search-input").value = "";
            switchView(resultView);
            viewRecord(resultCollection, resultId);
            return;
        }
        if (action === "clear-search") {
            state.search = "";
            renderCurrentView();
        }
    }

    function updateStatus(collection, id, status) {
        var allowed = collection === "requests" ? requestStatuses : applicationStatuses;
        if (allowed.indexOf(status) === -1) return Promise.resolve(false);
        var record = recordById(collection, id);
        if (!record || record.status === status) return Promise.resolve(false);
        return service.update(collection, id, { status: status }).then(function () {
            state.apiError = "";
            renderCurrentView();
            notify((collection === "requests" ? "Request" : "Application") + " status updated.");
            return true;
        });
    }

    document.addEventListener("click", function (event) {
        if (event.target.classList.contains("modal-backdrop")) {
            closeModal();
            return;
        }
        var viewButton = event.target.closest("[data-view]");
        if (viewButton && !viewButton.dataset.action) {
            switchView(viewButton.dataset.view);
            return;
        }
        var actionButton = event.target.closest("[data-action]");
        if (actionButton) handleAction(actionButton);

        if (!event.target.closest(".popover-anchor")) closePopovers();
        if (!event.target.closest(".global-search") && !event.target.closest(".global-search-results")) {
            document.getElementById("global-search-results").hidden = true;
        }
    });

    document.addEventListener("change", function (event) {
        var target = event.target;
        if (target.matches('[data-filter="status"]')) {
            if (state.view === "requests") state.filters.requests = target.value;
            else if (state.view === "admissions") state.filters.admissions = target.value;
            else if (state.view === "users") state.filters.users = target.value;
            state.pages[state.view] = 1;
            renderCurrentView();
        } else if (target.matches('[data-filter="category"]')) {
            state.filters.requestCategory = target.value;
            state.pages.requests = 1;
            renderCurrentView();
        } else if (target.matches('[data-filter="activity"]')) {
            state.filters.activity = target.value;
            state.pages.activity = 1;
            renderCurrentView();
        } else if (target.matches('[data-filter="submission-category"]')) {
            state.filters.submissionCategory = target.value;
            state.pages.submissions = 1;
            renderCurrentView();
        } else if (target.matches('[data-filter="submission-status"]')) {
            state.filters.submissionStatus = target.value;
            state.pages.submissions = 1;
            renderCurrentView();
        } else if (target.matches('[data-filter="submission-sort"]')) {
            state.submissionSort = target.value;
            state.pages.submissions = 1;
            renderCurrentView();
        } else if (target.matches('[data-action="submission-status"]')) {
            var submissionId = target.dataset.id;
            var statusValue = target.value;
            completeMutation(service.updateSubmission(submissionId, { status: statusValue }), "Submission status updated.", function () {
                renderCurrentView();
                if (modalRoot.querySelector("#submission-note-form")) {
                    var refreshedSubmission = recordById("submissions", submissionId);
                    if (refreshedSubmission) showSubmission(refreshedSubmission);
                }
            });
        } else if (target.matches('[data-action="quick-status"]')) {
            updateStatus(target.dataset.collection, target.dataset.id, target.value).catch(function (error) {
                renderCurrentView();
                showApiError(error);
            });
        } else if (target.id === "chart-range") {
            state.chartRange = target.value;
            renderCurrentView();
        }
    });

    document.addEventListener("input", function (event) {
        var target = event.target;
        if (target.id === "global-search-input") {
            if (state.view === "overview") openGlobalSearch(target.value);
            else {
                state.search = target.value;
                state.pages[state.view] = 1;
                renderCurrentView();
                target.focus();
            }
        } else if (target.matches('[data-role="table-search"]')) {
            var selection = target.selectionStart;
            state.search = target.value;
            state.pages[state.view] = 1;
            renderCurrentView();
            var replacement = pageContent.querySelector('[data-role="table-search"]');
            if (replacement) {
                replacement.focus();
                replacement.setSelectionRange(selection, selection);
            }
        }
    });

    document.addEventListener("submit", function (event) {
        if (event.target.id === "edit-request-form") {
            event.preventDefault();
            var form = event.target;
            if (!form.reportValidity()) return;
            var formData = new FormData(form);
            var changes = {
                name: String(formData.get("name")).trim(),
                email: String(formData.get("email")).trim(),
                phone: String(formData.get("phone")).trim(),
                category: String(formData.get("category")),
                status: String(formData.get("status")),
                description: String(formData.get("description")).trim()
            };
            var saveRequestButton = form.querySelector('[type="submit"]');
            saveRequestButton.disabled = true;
            completeMutation(service.update("requests", form.dataset.id, changes), "Request updated.", function () {
                closeModal();
                renderCurrentView();
            }).then(function () {
                if (saveRequestButton.isConnected) saveRequestButton.disabled = false;
            });
        } else if (event.target.id === "application-note-form") {
            event.preventDefault();
            var noteForm = event.target;
            var note = new FormData(noteForm).get("notes");
            var app = recordById("applications", noteForm.dataset.id);
            if (!app) return;
            var saveNoteButton = noteForm.querySelector('[type="submit"]');
            saveNoteButton.disabled = true;
            completeMutation(service.update("applications", app.id, { notes: String(note).trim() }), "Administrative note saved.", function () {
                showApplication(recordById("applications", app.id));
            }).then(function () {
                if (saveNoteButton.isConnected) saveNoteButton.disabled = false;
            });
        } else if (event.target.id === "submission-note-form") {
            event.preventDefault();
            var submissionForm = event.target;
            if (!submissionForm.reportValidity()) return;
            var noteValue = new FormData(submissionForm).get("note");
            var submissionNoteButton = submissionForm.querySelector('[type="submit"]');
            submissionNoteButton.disabled = true;
            completeMutation(service.updateSubmission(submissionForm.dataset.id, { note: String(noteValue || "") }), "Administrative note saved.", function () {
                var updatedSubmission = recordById("submissions", submissionForm.dataset.id);
                if (updatedSubmission) showSubmission(updatedSubmission);
            }).then(function () {
                if (submissionNoteButton.isConnected) submissionNoteButton.disabled = false;
            });
        }
    });

    function closeSidebar() {
        document.body.classList.remove("sidebar-open");
        document.getElementById("mobile-menu-button").setAttribute("aria-expanded", "false");
    }

    document.getElementById("mobile-menu-button").addEventListener("click", function () {
        var open = !document.body.classList.contains("sidebar-open");
        document.body.classList.toggle("sidebar-open", open);
        this.setAttribute("aria-expanded", String(open));
    });
    document.getElementById("sidebar-backdrop").addEventListener("click", closeSidebar);
    document.addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            closeSidebar();
            closePopovers();
            document.querySelector(".global-search").classList.remove("search-open");
            if (modalRoot.firstElementChild) closeModal();
            document.getElementById("global-search-results").hidden = true;
            document.querySelector(".global-search").classList.remove("search-open");
        }
        if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
            event.preventDefault();
            document.getElementById("global-search-input").focus();
        }
    });

    document.getElementById("global-search-input").addEventListener("keydown", function (event) {
        if (event.key === "Escape") {
            this.value = "";
            document.getElementById("global-search-results").hidden = true;
        }
    });

    window.addEventListener("higherground:submissions-changed", function () {
        service.refresh().then(renderCurrentView).catch(function (error) {
            state.apiError = error && error.message ? error.message : "Local submissions could not be refreshed.";
            console.error("Could not refresh locally stored submissions.", error);
            renderCurrentView();
        });
    });

    renderCurrentView();
    service.initialize().then(function (connected) {
        if (connected) {
            state.apiError = "";
            renderCurrentView();
        }
    }).catch(function (error) {
        state.apiError = error && error.message ? error.message : "Local submissions could not be loaded.";
        console.error("Could not load local submissions.", error);
        renderCurrentView();
        notify("Local submissions could not be loaded. " + state.apiError, "error");
    });
}());
