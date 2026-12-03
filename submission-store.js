window.SubmissionStore = (function () {
    "use strict";

    var databaseName = "higherground-academy-submissions";
    var databaseVersion = 1;
    var changeKey = "higherground-submissions-changed";
    var idCounter = 0;
    var channel = "BroadcastChannel" in window ? new BroadcastChannel("higherground-submissions") : null;

    try {
        window.localStorage.removeItem("higherground-admin-demo-v1");
        window.localStorage.removeItem("higherground-admin-theme");
    } catch (error) {
        console.error("Could not remove legacy dashboard browser data.", error);
    }

    function openDatabase() {
        return new Promise(function (resolve, reject) {
            if (!window.indexedDB) {
                reject(new Error("This browser does not support local submission storage."));
                return;
            }

            var request = window.indexedDB.open(databaseName, databaseVersion);
            request.onupgradeneeded = function () {
                var database = request.result;
                if (!database.objectStoreNames.contains("submissions")) {
                    database.createObjectStore("submissions", { keyPath: "id" });
                }
                if (!database.objectStoreNames.contains("documents")) {
                    var documents = database.createObjectStore("documents", { keyPath: "key" });
                    documents.createIndex("submissionId", "submissionId", { unique: false });
                }
            };
            request.onsuccess = function () { resolve(request.result); };
            request.onerror = function () { reject(request.error || new Error("Could not open local submission storage.")); };
            request.onblocked = function () { reject(new Error("Local submission storage is busy in another tab. Close older school-site tabs and try again.")); };
        });
    }

    function makeId() {
        if (window.crypto && typeof window.crypto.randomUUID === "function") {
            return "SUB-" + window.crypto.randomUUID().toUpperCase();
        }
        if (window.crypto && typeof window.crypto.getRandomValues === "function") {
            var bytes = new Uint8Array(16);
            window.crypto.getRandomValues(bytes);
            return "SUB-" + Array.prototype.map.call(bytes, function (byte) {
                return byte.toString(16).padStart(2, "0");
            }).join("").toUpperCase();
        }
        idCounter += 1;
        return "SUB-" + Date.now().toString(36).toUpperCase() + "-" + idCounter;
    }

    function signalChange() {
        window.dispatchEvent(new CustomEvent("higherground:submissions-changed"));
        if (channel) channel.postMessage("changed");
        try {
            window.localStorage.setItem(changeKey, String(Date.now()));
        } catch (error) {
            console.warn("Submissions are saved, but cross-tab updates are unavailable.", error);
        }
    }

    function receiveChange() {
        window.dispatchEvent(new CustomEvent("higherground:submissions-changed"));
    }

    if (channel) channel.onmessage = receiveChange;
    window.addEventListener("storage", function (event) {
        if (event.key === changeKey) receiveChange();
    });

    function list() {
        return openDatabase().then(function (database) {
            return new Promise(function (resolve, reject) {
                var transaction = database.transaction("submissions", "readonly");
                var request = transaction.objectStore("submissions").getAll();
                request.onsuccess = function () { resolve(request.result || []); };
                request.onerror = function () { reject(request.error || new Error("Could not read submissions.")); };
                transaction.onabort = function () { reject(transaction.error || new Error("Could not read submissions.")); };
            });
        });
    }

    function create(record, files) {
        var id = makeId();
        var submittedAt = new Date().toISOString();
        var documents = (files || []).map(function (item, index) {
            return {
                key: id + ":" + index,
                field: item.field,
                name: item.file.name,
                type: item.file.type || "application/octet-stream",
                size: item.file.size
            };
        });
        var savedRecord = Object.assign({}, record, {
            id: id,
            submittedAt: submittedAt,
            updatedAt: submittedAt,
            status: "new",
            notificationRead: false,
            documents: documents,
            notes: [],
            history: [{ action: "Submission received", actor: "Visitor", status: "new", createdAt: submittedAt }]
        });

        return openDatabase().then(function (database) {
            return new Promise(function (resolve, reject) {
                var transaction = database.transaction(["submissions", "documents"], "readwrite");
                transaction.objectStore("submissions").add(savedRecord);
                var documentStore = transaction.objectStore("documents");
                (files || []).forEach(function (item, index) {
                    documentStore.add({
                        key: id + ":" + index,
                        submissionId: id,
                        file: item.file
                    });
                });
                transaction.oncomplete = function () {
                    signalChange();
                    resolve(savedRecord);
                };
                transaction.onerror = function () { reject(transaction.error || new Error("Could not save this submission.")); };
                transaction.onabort = function () { reject(transaction.error || new Error("Could not save this submission.")); };
            });
        });
    }

    function update(id, changes) {
        var allowedStatuses = ["new", "pending", "in-progress", "resolved", "rejected", "approved"];
        var editableFields = ["name", "email", "phone", "category", "subject", "message", "description"];
        var allowedCategories = ["admission_application", "contact_message", "general_inquiry", "course_inquiry", "other_request"];
        return openDatabase().then(function (database) {
            return new Promise(function (resolve, reject) {
                var transaction = database.transaction("submissions", "readwrite");
                var store = transaction.objectStore("submissions");
                var request = store.get(id);
                var updatedRecord;
                var failure;

                request.onsuccess = function () {
                    if (!request.result) {
                        failure = new Error("This submission is no longer available.");
                        transaction.abort();
                        return;
                    }

                    updatedRecord = request.result;
                    var changedAt = new Date().toISOString();
                    var edited = false;
                    editableFields.forEach(function (field) {
                        if (!Object.prototype.hasOwnProperty.call(changes, field)) return;
                        if (field === "category" && allowedCategories.indexOf(changes.category) === -1) {
                            failure = new TypeError("Choose a valid submission category.");
                            transaction.abort();
                            return;
                        }
                        var value = String(changes[field] == null ? "" : changes[field]).trim();
                        if (updatedRecord[field] !== value) {
                            updatedRecord[field] = value;
                            edited = true;
                        }
                    });
                    if (failure) return;
                    if (edited) {
                        updatedRecord.history.push({
                            action: "Submission details edited",
                            actor: "Administrator",
                            createdAt: changedAt
                        });
                    }
                    if (Object.prototype.hasOwnProperty.call(changes, "status")) {
                        if (allowedStatuses.indexOf(changes.status) === -1) {
                            failure = new TypeError("Choose a valid submission status.");
                            transaction.abort();
                            return;
                        }
                        if (updatedRecord.status !== changes.status) {
                            updatedRecord.status = changes.status;
                            updatedRecord.history.push({
                                action: "Status changed",
                                actor: "Administrator",
                                status: changes.status,
                                createdAt: changedAt
                            });
                        }
                    }
                    if (typeof changes.note === "string" && changes.note.trim()) {
                        var note = { text: changes.note.trim(), createdAt: changedAt };
                        updatedRecord.notes.push(note);
                        updatedRecord.history.push({
                            action: "Administrative note added",
                            actor: "Administrator",
                            detail: note.text,
                            createdAt: changedAt
                        });
                    }
                    if (Object.prototype.hasOwnProperty.call(changes, "notificationRead")) {
                        updatedRecord.notificationRead = Boolean(changes.notificationRead);
                    }
                    updatedRecord.updatedAt = changedAt;
                    store.put(updatedRecord);
                };
                transaction.oncomplete = function () {
                    signalChange();
                    resolve(updatedRecord);
                };
                transaction.onerror = function () { reject(failure || transaction.error || new Error("Could not update this submission.")); };
                transaction.onabort = function () { reject(failure || transaction.error || new Error("Could not update this submission.")); };
            });
        });
    }

    function remove(id) {
        return openDatabase().then(function (database) {
            return new Promise(function (resolve, reject) {
                var transaction = database.transaction(["submissions", "documents"], "readwrite");
                transaction.objectStore("submissions").delete(id);
                var documentIndex = transaction.objectStore("documents").index("submissionId");
                var request = documentIndex.openCursor(IDBKeyRange.only(id));
                request.onsuccess = function () {
                    var cursor = request.result;
                    if (cursor) {
                        cursor.delete();
                        cursor.continue();
                    }
                };
                transaction.oncomplete = function () {
                    signalChange();
                    resolve();
                };
                transaction.onerror = function () { reject(transaction.error || new Error("Could not delete this submission.")); };
                transaction.onabort = function () { reject(transaction.error || new Error("Could not delete this submission.")); };
            });
        });
    }

    function readDocument(key) {
        return openDatabase().then(function (database) {
            return new Promise(function (resolve, reject) {
                var request = database.transaction("documents", "readonly").objectStore("documents").get(key);
                request.onsuccess = function () {
                    if (!request.result) {
                        reject(new Error("The uploaded document is no longer available in this browser."));
                        return;
                    }
                    resolve(request.result.file);
                };
                request.onerror = function () { reject(request.error || new Error("Could not read the uploaded document.")); };
            });
        });
    }

    function markAllRead() {
        return openDatabase().then(function (database) {
            return new Promise(function (resolve, reject) {
                var transaction = database.transaction("submissions", "readwrite");
                var store = transaction.objectStore("submissions");
                var request = store.getAll();
                var changed = false;
                request.onsuccess = function () {
                    (request.result || []).forEach(function (record) {
                        if (!record.notificationRead) {
                            record.notificationRead = true;
                            record.updatedAt = new Date().toISOString();
                            store.put(record);
                            changed = true;
                        }
                    });
                };
                transaction.oncomplete = function () {
                    if (changed) signalChange();
                    resolve();
                };
                transaction.onerror = function () { reject(transaction.error || new Error("Could not mark notifications as read.")); };
                transaction.onabort = function () { reject(transaction.error || new Error("Could not mark notifications as read.")); };
            });
        });
    }

    return {
        list: list,
        create: create,
        update: update,
        remove: remove,
        readDocument: readDocument,
        markAllRead: markAllRead
    };
}());
